# Load testing

Two tools, one workload: everyone on a board draws non-stop (a stroke grows every 100 ms for
1–3 s, then a short pause), and every client times how long the others' strokes take to arrive.
That's far heavier than real use, where people draw in bursts.

| Tool                                                           | Runs against                                                      | Measures                                                                                                   |
| -------------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @mentroo/collab load` (`load/boards.ts`)        | Collab servers it starts itself on a throwaway local database     | Delivery, collab CPU and memory, database writes and WAL                                                   |
| `pnpm --filter @mentroo/collab load:hosted` (`load/hosted.ts`) | A deployed environment: real load balancer, API, collab, Supabase | What people see: connect time, delivery, drops, failures. Server metrics come from CloudWatch and Supabase |

## Laptop results (11 December 2026)

Apple M1, Postgres 17 and Valkey in Docker, one load generator process. **Not evidence of
production capacity**: Fargate's 0.5 vCPU tasks are slower than a laptop core, and there's no real
network in between.

| Run                                                    | Connections | Delivery p50 / p95 / p99                       | Collab CPU avg / max | DB writes    |
| ------------------------------------------------------ | ----------- | ---------------------------------------------- | -------------------- | ------------ |
| 50 boards × 4, 1 server                                | 200         | 1 / 6 / 21 ms                                  | 21% / 57%            | 0.2 MB/s WAL |
| 100 × 4, 1 server, recording                           | 400         | 13 / 137 / 477 ms (generator partly saturated) | 43% / 110%           | 1.7 MB/s WAL |
| 50 × 4, 2 servers via Redis                            | 200         | 4 / 151 / 477 ms                               | 35% / 82% each       | 0.2 MB/s WAL |
| Hosted mode against the local stack: 10 × 3, recording | 30          | 1 / 4 / 16 ms                                  | —                    | —            |

The last row only proves the hosted tool works end to end (accounts, sign-in, boards, invites,
recording, clean-up); it's not a capacity number.

## Running it in QA (to do before launch)

QA runs production's topology (2+ tasks of each service, Multi-AZ Redis), which is why it's the
place to measure.

1. **Where to run it from:** not a laptop on home Wi-Fi (its upload would be the bottleneck). Use
   an EC2 instance in QA's region (c7g.xlarge or similar; Node 24), outside the VPC is fine: it
   goes through the public load balancer like real people.
2. **Settings** (QA's, never prod's; the tool refuses hosts that don't look like dev, qa or
   localhost):

   ```bash
   export API_URL=https://api.qa.mentroo.com COLLAB_URL=wss://collab.qa.mentroo.com SUPABASE_URL=https://<qa-ref>.supabase.co
   ```

   ```bash
   export SUPABASE_ANON_KEY=<qa public key> SUPABASE_SERVICE_ROLE_KEY=<qa service key, from the Supabase dashboard; never commit it>
   ```

3. **Steps, each 5 minutes, with 5 minutes' rest between them** (so autoscaling settles):

   | Step | Command                                                                    | What it shows                      |
   | ---- | -------------------------------------------------------------------------- | ---------------------------------- |
   | A    | `BOARDS=25 PEOPLE=4 SECONDS=300 pnpm --filter @mentroo/collab load:hosted` | Baseline: 100 people               |
   | B    | `BOARDS=50 PEOPLE=4 SECONDS=300 …`                                         | 200 people                         |
   | C    | `BOARDS=100 PEOPLE=4 SECONDS=300 …`                                        | 400 people: expect autoscaling     |
   | D    | `BOARDS=100 PEOPLE=4 SECONDS=300 RECORD=1 …`                               | Recording overhead                 |
   | E    | `BOARDS=10 PEOPLE=40 SECONDS=300 …`                                        | Big groups: 40 on each board       |
   | F    | Step C, then redeploy collab mid-run (Actions → Deploy)                    | Rolling deploy: drops and recovery |

4. **While each runs, record from the dashboards** (same time window):
   - ECS → `collab` and `api`: CPU and memory per task, task count (autoscaling).
   - ALB → target response time p50/p95/p99, 5xx count, active connections, processed bytes.
   - ElastiCache → CPU, memory, network bytes.
   - Supabase → database CPU, connections, disk I/O.
5. **Write the results** into the table below: the tool's JSON output plus the dashboard figures.
   The first resource to reach about 70% is the first bottleneck; fix or scale that before going
   further.
6. **Clean-up** happens by itself (the tool deletes its accounts and everything they made). Check
   Supabase → Authentication shows no `load-…@example.com` accounts afterwards.

| Date | Step | Connections | Delivery p50/p95/p99 | Drops / failures | Collab CPU (avg, tasks) | API p95 | DB CPU | First bottleneck |
| ---- | ---- | ----------- | -------------------- | ---------------- | ----------------------- | ------- | ------ | ---------------- |
|      | A–F  |             |                      |                  |                         |         |        | **Not run yet**  |

Calls aren't part of this load: media goes to Cloudflare's SFU, not our servers. Their capacity is
checked with the group-size rows in [call-test-plan.md](call-test-plan.md).
