export default function Companion({ small = false }: { small?: boolean }) {
  return (
    <svg
      className={small ? "companion small" : "companion"}
      viewBox="0 0 360 260"
      role="img"
      aria-label="Sprout the frog tending a seedling"
    >
      <ellipse
        cx="185"
        cy="231"
        rx="124"
        ry="13"
        fill="#243C35"
        opacity=".08"
      />
      <path
        d="M32 218 Q55 187 71 216 M270 216 Q284 195 295 217"
        fill="none"
        stroke="#90A56A"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M175 213 C142 225 95 224 95 198 C92 172 109 136 130 134 L222 136 C247 150 259 187 247 208 C234 230 211 222 198 217"
        fill="#97B571"
        stroke="#345E4B"
        strokeWidth="3"
      />
      <ellipse cx="171" cy="179" rx="73" ry="45" fill="#AFC889" />
      <circle
        cx="125"
        cy="123"
        r="31"
        fill="#AFC889"
        stroke="#345E4B"
        strokeWidth="3"
      />
      <circle
        cx="213"
        cy="123"
        r="31"
        fill="#AFC889"
        stroke="#345E4B"
        strokeWidth="3"
      />
      <ellipse cx="168" cy="150" rx="77" ry="42" fill="#AFC889" />
      <ellipse cx="128" cy="123" rx="6" ry="9" fill="#243C35" />
      <ellipse cx="210" cy="123" rx="6" ry="9" fill="#243C35" />
      <circle cx="130" cy="120" r="2" fill="#fff" />
      <circle cx="212" cy="120" r="2" fill="#fff" />
      <ellipse cx="113" cy="152" rx="11" ry="6" fill="#E4A38C" />
      <ellipse cx="226" cy="152" rx="11" ry="6" fill="#E4A38C" />
      <path
        d="M155 153 Q169 168 184 153"
        stroke="#345E4B"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M105 186 Q74 180 86 207 Q103 222 132 210 M227 184 Q255 173 259 198"
        fill="#AFC889"
        stroke="#345E4B"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M249 201 L293 201 L286 231 L257 231 Z"
        fill="#D99578"
        stroke="#A9664F"
        strokeWidth="2"
      />
      <path
        d="M271 200 L271 163"
        stroke="#345E4B"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M271 181 Q242 180 246 160 Q269 158 271 181 M271 173 Q294 174 299 150 Q275 147 271 173"
        fill="#7D9D60"
      />
      <path
        d="M162 98 L166 74 M166 85 Q145 87 145 68 Q163 65 166 85 M166 79 Q184 81 189 62 Q170 59 166 79"
        fill="#6B9057"
        stroke="#345E4B"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M65 91 L68 82 L71 91 L80 94 L71 97 L68 106 L65 97 L56 94 Z M285 90 L287 84 L290 90 L296 93 L290 95 L287 102 L285 95 L279 93 Z"
        fill="#D9B879"
      />
    </svg>
  );
}
