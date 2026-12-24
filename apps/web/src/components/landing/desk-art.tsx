import styles from './desk.module.css';

/** The artwork sits outside the interactive canvas. Only the two tools move, once on entry. */
export function DeskArt() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 select-none">
      <svg aria-hidden="true" viewBox="0 0 260 260" className={styles.left} fill="none">
        <defs>
          <linearGradient id="pointer-face" x2=".8" y2="1">
            <stop stopColor="#e8ddff" />
            <stop offset=".42" stopColor="#b79aff" />
            <stop offset="1" stopColor="#9171fa" />
          </linearGradient>
          <linearGradient id="pointer-edge">
            <stop stopColor="#8966de" />
            <stop offset=".55" stopColor="#5c40b0" />
            <stop offset=".76" stopColor="#9571f6" />
            <stop offset="1" stopColor="#5539ac" />
          </linearGradient>
          <path
            id="pointer-body"
            d="M171 50Q184 44 181 59L154 165Q151 178 141 168L119 143L93 173Q88 179 81 173L65 159Q59 154 65 147L93 117L63 101Q50 94 63 89Z"
          />
        </defs>
        <path
          d="M-8 222C37 260 94 200 59 191C23 181 34 250 102 161"
          stroke="#9981ed"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray="6 9"
        />
        <g className={styles.tool}>
          <use
            href="#pointer-body"
            transform="translate(1 11)"
            fill="url(#pointer-edge)"
            stroke="url(#pointer-edge)"
            strokeWidth="5"
          />
          <use href="#pointer-body" fill="url(#pointer-face)" stroke="#d9caff" strokeWidth="4" />
          <path
            d="M65 94L168 55M69 154L99 119"
            stroke="#fff"
            strokeWidth="3"
            strokeLinecap="round"
            opacity=".63"
          />
        </g>
        <g stroke="#9171fa" strokeWidth="5" strokeLinecap="round">
          <path d="M185 21L191 6M204 33L221 20M210 54L232 53" />
        </g>
        <path d="M37 33Q44 53 58 53Q40 58 38 77Q32 58 16 57Q32 51 37 33" fill="#ffc338" />
      </svg>
      <svg aria-hidden="true" viewBox="0 0 280 280" className={styles.right} fill="none">
        <defs>
          <linearGradient id="wood">
            <stop stopColor="#e4a66a" />
            <stop offset=".32" stopColor="#ffebc1" />
            <stop offset="1" stopColor="#cc7c42" />
          </linearGradient>
          <linearGradient id="lacquer">
            <stop stopColor="#ffa51f" />
            <stop offset=".28" stopColor="#ffd757" />
            <stop offset=".33" stopColor="#ffbf22" />
            <stop offset=".73" stopColor="#ffae00" />
            <stop offset=".76" stopColor="#f58b03" />
            <stop offset="1" stopColor="#da6200" />
          </linearGradient>
          <linearGradient id="metal">
            <stop stopColor="#a5a5ad" />
            <stop offset=".24" stopColor="#fff" />
            <stop offset=".65" stopColor="#c3c5d1" />
            <stop offset=".94" stopColor="#797887" />
          </linearGradient>
          <linearGradient id="rubber">
            <stop stopColor="#fa8689" />
            <stop offset=".3" stopColor="#ffabae" />
            <stop offset="1" stopColor="#df4e64" />
          </linearGradient>
        </defs>
        <path
          d="M10 236C75 214 104 244 148 225S127 196 127 230S227 241 265 215"
          stroke="#f4a111"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <g className={styles.tool}>
          <g transform="translate(64 227) rotate(39)">
            <path
              d="M-23 -191V-225Q-23 -237 -10 -237H10Q23 -237 23 -225V-191"
              fill="url(#rubber)"
            />
            <path d="M-23 -60L-2 -2Q0 2 2 -2L23 -60V-82H-23Z" fill="url(#wood)" />
            <path d="M-7 -16Q0 -21 7 -16L2 -2Q0 2 -2 -2Z" fill="#28232a" />
            <path
              d="M-23 -198H23V-60Q17 -69 10 -60Q0 -71 -9 -60Q-16 -69 -23 -60Z"
              fill="url(#lacquer)"
            />
            <path d="M-11 -67V-181" stroke="#fff3b6" strokeWidth="2" strokeLinecap="round" />
            <rect x="-24" y="-209" width="48" height="28" rx="3" fill="url(#metal)" />
            {[-204, -199, -191, -186].map((y) => (
              <path key={y} d={`M-23 ${y}h46`} stroke="#504b5d" opacity=".34" strokeWidth="1.6" />
            ))}
          </g>
        </g>
        <path d="M61 47Q67 71 84 72Q64 78 61 98Q56 76 37 74Q57 67 61 47" fill="#b697ff" />
        <path
          d="M228 130Q233 146 246 147Q231 151 228 166Q225 152 211 148Q224 145 228 130"
          fill="#ffa913"
        />
      </svg>
    </div>
  );
}
