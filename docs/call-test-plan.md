# Call compatibility test plan

Calls go browser → Cloudflare Realtime SFU (WebRTC), with Cloudflare TURN for networks that block
direct media. This plan says what's automated, what needs real devices, and how to run and
record each check. **Nothing below is marked passed unless it was actually run.** As of
11 December 2026, only the automated rows have been run.

## 1. Automated (runs in Chromium with fake camera and microphone)

| Check                                                                           | Where                                                          | Status                                |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------- |
| Two people join one board's call through the real SFU and each sees both videos | `e2e/call.spec.ts`                                             | **Passed** (local stack, 11 Dec 2026) |
| Switching the microphone mid-call keeps the call going for both                 | `e2e/call.spec.ts`                                             | **Passed**                            |
| Leaving ends the call for you only                                              | `e2e/call.spec.ts`                                             | **Passed**                            |
| Pulling tracks only from people on the same board (server check)                | `apps/api/test/api.test.ts`                                    | **Passed**                            |
| Reconnect logic after the connection fails                                      | Code path only (`lib/call.ts`), no automated network fault yet | Not automated                         |

Fake devices can't show real camera quirks, Safari's media stack, mobile power saving or real
networks. Everything below needs real devices.

## 2. Devices and browsers (manual)

Run in **QA**, two to six people, each on a different device, using a QA test account each.

| #   | Device and browser                            | Status  |
| --- | --------------------------------------------- | ------- |
| D1  | iPhone, Safari (current iOS)                  | Not run |
| D2  | iPhone, Safari (iOS one version back)         | Not run |
| D3  | Android phone, Chrome                         | Not run |
| D4  | iPad, Safari (with Apple Pencil on the board) | Not run |
| D5  | Mac, Safari                                   | Not run |
| D6  | Mac or Windows, Chrome                        | Not run |
| D7  | Mac or Windows, Firefox                       | Not run |
| D8  | Windows, Edge                                 | Not run |

For **each** device, run scenarios S1–S8:

| #   | Scenario                     | Steps                                                                                          | Pass when                                                                                                  |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| S1  | Join                         | Open a board, press Join call, allow camera and microphone                                     | You see yourself; others see and hear you within 5 s                                                       |
| S2  | Permission denied            | Deny the camera prompt (or turn it off in site settings), press Join call                      | You join with microphone only and see "Your camera isn't available…"; deny both: a clear message, no crash |
| S3  | Switch devices               | Microphone and camera menu → pick another microphone, then another camera (phones: front/back) | Others keep hearing and seeing you; no one drops                                                           |
| S4  | Unplug a device              | Unplug a USB or Bluetooth headset mid-call                                                     | The call switches to another microphone and says so; others still hear you                                 |
| S5  | Mute and camera off          | Toggle both                                                                                    | Others see your state change within 2 s                                                                    |
| S6  | Background and lock (phones) | Switch apps for 30 s, lock the phone for 30 s, come back                                       | Call resumes (or reconnects by itself) without rejoining                                                   |
| S7  | Draw and read during a call  | Draw for a minute; open a PDF in a reading room                                                | No stutter in drawing; audio stays clear                                                                   |
| S8  | Leave and rejoin             | Leave, then join again                                                                         | Works the second time without a reload                                                                     |

## 3. Networks (manual)

| #   | Network                      | How to set it up                                                                                                 | Pass when                                                                                       | Status  |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------- |
| N1  | Home or office Wi-Fi         | —                                                                                                                | S1 passes                                                                                       | Not run |
| N2  | Mobile data (4G/5G)          | Phone with Wi-Fi off                                                                                             | S1 passes; audio clear for 5 minutes                                                            | Not run |
| N3  | Wi-Fi → mobile data mid-call | Start on Wi-Fi, walk out of range or turn Wi-Fi off                                                              | Call reconnects by itself within 15 s ("Reconnecting…" then back)                               | Not run |
| N4  | Strict firewall: UDP blocked | A network that only allows TCP 443 (some schools and offices; or block outbound UDP on a test laptop's firewall) | Call connects through TURN over TLS; `chrome://webrtc-internals` shows a `relay` candidate pair | Not run |
| N5  | Poor connection              | Chrome DevTools → Network → custom profile 1 Mbit/s, 300 ms latency, 2% loss                                     | Audio stays understandable; video drops quality first                                           | Not run |
| N6  | Connection lost for 10 s     | Turn networking off for 10 s, then on                                                                            | Call and board both come back without a reload                                                  | Not run |

## 4. Group size (manual)

| #   | Check                                   | Pass when                                                                                            | Status  |
| --- | --------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------- |
| G1  | 6 people with cameras                   | Everyone hears everyone; each sees up to 6 cameras                                                   | Not run |
| G2  | 10 people, cameras on                   | Everyone hears everyone; each sees 6 cameras (the host's first); no one's download exceeds ~4 Mbit/s | Not run |
| G3  | Host mutes everyone, removes one person | Muted people see why; the removed person leaves the call and board                                   | Not run |

## 5. Not supported (not tested)

- **Screen sharing:** Mentroo doesn't have it yet (audit P2). Nothing to test.
- **Choosing the speaker (audio output):** not built; browsers use the system default.

## 6. Recording results

For each run, record the date, environment (QA), device and OS version, browser version, network,
scenario, result, and a link to a screen recording for failures. Keep the table in this file up to
date: a row is **Passed** only with a date and the person who ran it.

| Date        | Who       | Device / browser                     | Network  | Scenarios     | Result | Notes                         |
| ----------- | --------- | ------------------------------------ | -------- | ------------- | ------ | ----------------------------- |
| 11 Dec 2026 | Automated | Chromium (fake devices), local stack | Loopback | e2e call spec | Passed | Not evidence for real devices |
