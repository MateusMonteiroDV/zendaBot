import React from "react";

export default function Zenda() {
  return (
    <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 320" fill="none" strokeLinejoin="round" strokeLinecap="round">
    <ellipse cx="176" cy="286" rx="97" ry="8" fill="#103b30" opacity=".1"/>
    <g className="mascot-body">
      <g stroke="#0a392f" strokeWidth="13">
        <path d="M149 207Q137 239 139 264M213 207Q220 235 235 260"/>
      </g>
      <g fill="#fefdf1" stroke="#0a392f" strokeWidth="5">
        <path d="M124 251Q144 246 151 255L152 277Q127 285 88 281Q85 259 118 260Z"/>
        <path d="M221 257L240 249L247 259Q278 255 280 278Q260 285 224 281Z"/>
        <path d="M89 274Q127 277 151 270M224 274Q252 277 278 271"/>
      </g>
      <g className="mascot-arm">
        <path d="M256 164Q295 181 308 132" stroke="#0a392f" strokeWidth="14"/>
        <path d="M302 141Q287 132 287 116Q288 107 299 115L295 94Q297 86 304 91L311 108L315 86Q320 80 324 88L323 109L334 97Q344 95 341 106L334 128Q327 148 302 141Z" fill="#fffdf0" stroke="#0a392f" strokeWidth="5"/>
        <path d="M298 115Q309 118 310 129" stroke="#0a392f" strokeWidth="4"/>
      </g>
      <g className="mascot-head">
        <path d="M77 156C57 94 109 46 169 48Q215 46 242 31L236 53C292 81 304 169 244 206Q203 234 144 221L88 240L97 202Q82 185 77 156Z" fill="#40d99c" stroke="#0a392f" strokeWidth="6"/>
        <path d="M94 234L101 200Q83 182 79 152Q108 214 191 207Q242 202 268 172Q235 237 145 218Z" fill="#0bac78"/>
        <path d="M120 125C119 75 187 71 213 83C270 75 285 162 233 179C186 200 112 182 120 125Z" fill="#ecffdc"/>
        <g className="mascot-gaze" fill="#0a392f">
          <g className="mascot-eyes"><ellipse cx="171" cy="126" rx="8.5" ry="15"/><ellipse cx="231" cy="121" rx="8.5" ry="15"/></g>
          <path className="mascot-happy" opacity="0" d="M158 126q12-19 24 0M220 121q10-18 21 0" fill="none" stroke="#0a392f" strokeWidth="6"/>
          <path className="mascot-mouth" d="M189 147Q204 162 218 144" fill="none" stroke="#0a392f" strokeWidth="5"/>
        </g>
        <path d="M143 146l11-2M241 139l10-2" stroke="#ff8f64" strokeWidth="7"/>
        <path d="M89 135C78 69 132 19 199 47" stroke="#0a392f" strokeWidth="11"/>
        <rect x="73" y="116" width="40" height="56" rx="18" fill="#ff8953" stroke="#0a392f" strokeWidth="6" transform="rotate(-12 93 144)"/>
        <path d="M99 171Q113 195 161 184" stroke="#0a392f" strokeWidth="5"/>
        <rect x="151" y="177" width="26" height="12" rx="6" fill="#0a392f" transform="rotate(-10 164 183)"/>
      </g>
      <path d="M90 166Q38 180 73 211" stroke="#0a392f" strokeWidth="14"/>
      <path d="M62 208Q70 192 83 194Q104 196 95 216Q87 232 73 225Q61 222 62 208Z" fill="#fffdf0" stroke="#0a392f" strokeWidth="5"/>
      <g className="mascot-effect" opacity="0">
        <circle cx="302" cy="61" r="29" fill="#0a392f"/><path stroke="#87ffb4" strokeWidth="7" d="m288 61 10 10 17-21"/>
        <path d="M60 84 39 72M74 68 62 45M54 104l-19 2" stroke="#ff8953" strokeWidth="7"/>
      </g>
      <g className="mascot-thinking" opacity="0" fill="#0a392f"><circle cx="274" cy="56" r="5"/><circle cx="293" cy="46" r="7"/><circle cx="316" cy="32" r="9"/></g>
    </g>
    </svg>
  );
}
