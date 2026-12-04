import React from "react";

export default function HeroFoldersSvg() {
  return (
    <div className="hero-folders-svg-wrap" aria-hidden="true">
      <svg
        className="hero-folders-svg"
        viewBox="0 0 1160 430"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          {/* Shadows */}
          <filter id="folderShadow" x="-12%" y="-12%" width="128%" height="132%">
            <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor="#1E1B4B" floodOpacity="0.22" />
          </filter>
          <filter id="paperShadow" x="-10%" y="-10%" width="124%" height="124%">
            <feDropShadow dx="0" dy="4" stdDeviation="6" floodColor="#0F172A" floodOpacity="0.12" />
          </filter>
          <filter id="softBlur" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="10" />
          </filter>
          <filter id="heavyBlur" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="16" />
          </filter>

          {/* Folder 1: Amber */}
          <linearGradient id="amberBack" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FBBF24" />
            <stop offset="100%" stopColor="#D97706" />
          </linearGradient>
          <linearGradient id="amberFront" x1="15%" y1="0%" x2="85%" y2="100%">
            <stop offset="0%" stopColor="#FDBA74" />
            <stop offset="42%" stopColor="#FB923C" />
            <stop offset="100%" stopColor="#EA580C" />
          </linearGradient>

          {/* Folder 2: Electric Blue */}
          <linearGradient id="blueBack" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#60A5FA" />
            <stop offset="100%" stopColor="#2563EB" />
          </linearGradient>
          <linearGradient id="blueFront" x1="10%" y1="0%" x2="90%" y2="100%">
            <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.92" />
            <stop offset="48%" stopColor="#2563EB" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#1D4ED8" stopOpacity="0.98" />
          </linearGradient>

          {/* Folder 3: Forest / Frosted Mint Green */}
          <linearGradient id="greenBack" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#065F46" />
            <stop offset="100%" stopColor="#022C22" />
          </linearGradient>
          <linearGradient id="greenFront" x1="20%" y1="0%" x2="80%" y2="100%">
            <stop offset="0%" stopColor="#A7F3D0" stopOpacity="0.88" />
            <stop offset="38%" stopColor="#6EE7B7" stopOpacity="0.72" />
            <stop offset="76%" stopColor="#10B981" stopOpacity="0.86" />
            <stop offset="100%" stopColor="#064E3B" stopOpacity="0.96" />
          </linearGradient>

          {/* Folder 4: Purple & Frosted Mint-Coral */}
          <linearGradient id="purpleBack" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#A855F7" />
            <stop offset="100%" stopColor="#7E22CE" />
          </linearGradient>
          <linearGradient id="orchidFront" x1="20%" y1="0%" x2="55%" y2="100%">
            <stop offset="0%" stopColor="#86EFAC" stopOpacity="0.86" />
            <stop offset="48%" stopColor="#A7F3D0" stopOpacity="0.62" />
            <stop offset="78%" stopColor="#E9D5FF" stopOpacity="0.68" />
            <stop offset="100%" stopColor="#E11D48" stopOpacity="0.84" />
          </linearGradient>

          {/* Media card gradient inside Folder 4 */}
          <linearGradient id="mediaSky" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#06B6D4" />
            <stop offset="100%" stopColor="#3B82F6" />
          </linearGradient>

          {/* Clip paths for frosted pocket interior effects */}
          <clipPath id="bluePocketClip">
            <path d="M236 154 C236 142 246 132 258 132 L348 132 C366 132 378 148 398 148 L552 148 C565 148 575 158 575 171 L575 362 C575 376 564 387 550 387 L258 387 C246 387 236 377 236 364 Z" />
          </clipPath>
          <clipPath id="greenPocketClip">
            <path d="M562 150 C562 137 573 128 586 129 L666 136 C684 138 696 156 716 158 L876 172 C889 173 898 184 897 197 L880 385 C879 398 867 408 854 407 L564 381 C551 380 541 368 542 355 Z" />
          </clipPath>
          <clipPath id="purplePocketClip">
            <path d="M842 144 C842 134 851 126 862 127 L982 136 C998 137 1009 114 1029 116 L1120 123 C1132 124 1141 135 1140 147 L1124 345 C1123 358 1112 367 1099 366 L844 346 C831 345 822 334 823 321 Z" />
          </clipPath>
        </defs>

        {/* ================= 1. AMBER FOLDER (LEFT) ================= */}
        <g className="svg-folder-reveal svg-folder-reveal--1">
        <g className="svg-folder-float svg-folder-float--1">
        <g className="svg-folder-group" filter="url(#folderShadow)" transform="rotate(-6 190 215)">
          {/* Back plate + tab */}
          <path
            d="M36 58 C36 44 47 33 61 33 L162 33 C174 33 183 41 190 50 L196 58 L352 58 C366 58 377 69 377 83 L377 316 C377 330 366 341 352 341 L61 341 C47 341 36 330 36 316 Z"
            fill="url(#amberBack)"
          />
          {/* White document sheet peeking out */}
          <rect
            x="58"
            y="72"
            width="294"
            height="220"
            rx="16"
            fill="#FFFFFF"
            filter="url(#paperShadow)"
          />
          {/* Front amber pocket */}
          <path
            d="M36 122 C36 109 47 98 60 98 L166 98 C184 98 195 113 214 113 L354 113 C367 113 377 123 377 136 L377 316 C377 330 366 341 352 341 L61 341 C47 341 36 330 36 316 Z"
            fill="url(#amberFront)"
          />
          {/* Subtle top edge highlight */}
          <path
            d="M42 114 C48 104 56 100 66 100 L165 100 C183 100 194 115 214 115 L354 115 C363 115 370 119 374 126"
            stroke="#FED7AA"
            strokeWidth="2"
            strokeOpacity="0.65"
            fill="none"
          />
        </g>
        </g>
        </g>

        {/* ================= 2. ELECTRIC BLUE FOLDER (CENTER-LEFT) ================= */}
        <g className="svg-folder-reveal svg-folder-reveal--2">
        <g className="svg-folder-float svg-folder-float--2">
        <g className="svg-folder-group" filter="url(#folderShadow)" transform="rotate(-3 405 240)">
          {/* Back plate with right tab */}
          <path
            d="M236 112 C236 98 247 87 261 87 L448 87 L456 76 C462 67 471 61 482 61 L550 61 C564 61 575 72 575 86 L575 362 C575 376 564 387 550 387 L261 387 C247 387 236 376 236 362 Z"
            fill="url(#blueBack)"
          />

          {/* 3 Fanned white documents inside */}
          <g filter="url(#paperShadow)">
            <rect
              x="252"
              y="72"
              width="196"
              height="220"
              rx="14"
              fill="#F8FAFC"
              transform="rotate(-9 350 182)"
            />
            <rect
              x="288"
              y="66"
              width="196"
              height="220"
              rx="14"
              fill="#F1F5F9"
              transform="rotate(-4 386 176)"
            />
            <g transform="rotate(2 426 176)">
              <rect x="328" y="64" width="198" height="224" rx="14" fill="#FFFFFF" />
              <rect x="352" y="88" width="54" height="10" rx="5" fill="#E2E8F0" />
              <rect x="416" y="88" width="84" height="10" rx="5" fill="#E2E8F0" />
              <rect x="352" y="110" width="148" height="10" rx="5" fill="#E2E8F0" />
              <rect x="352" y="132" width="132" height="10" rx="5" fill="#E2E8F0" />
              <rect x="352" y="154" width="144" height="10" rx="5" fill="#E2E8F0" />
            </g>
          </g>

          {/* Blurred ambient blobs behind frosted front */}
          <g clipPath="url(#bluePocketClip)">
            <circle cx="310" cy="212" r="22" fill="#A855F7" opacity="0.45" filter="url(#heavyBlur)" />
            <circle cx="364" cy="212" r="22" fill="#EC4899" opacity="0.4" filter="url(#heavyBlur)" />
            <circle cx="418" cy="212" r="22" fill="#38BDF8" opacity="0.45" filter="url(#heavyBlur)" />
          </g>

          {/* Frosted Blue Front Pocket */}
          <path
            d="M236 154 C236 142 246 132 258 132 L348 132 C366 132 378 148 398 148 L552 148 C565 148 575 158 575 171 L575 362 C575 376 564 387 550 387 L258 387 C246 387 236 377 236 364 Z"
            fill="url(#blueFront)"
          />
          <path
            d="M240 144 C244 137 251 134 259 134 L348 134 C365 134 377 150 398 150 L552 150 C561 150 568 154 572 160"
            stroke="#93C5FD"
            strokeWidth="2"
            strokeOpacity="0.7"
            fill="none"
          />

          {/* User silhouette badge in bottom-left */}
          <g transform="translate(262, 326)" opacity="0.42">
            <circle cx="20" cy="20" r="18" fill="#1E3A8A" />
            <circle cx="20" cy="14" r="6" fill="#93C5FD" />
            <path d="M9 31 C11 24 29 24 31 31" fill="#93C5FD" />
          </g>
        </g>
        </g>
        </g>

        {/* ================= 4. PURPLE / IRIDESCENT FOLDER (RIGHT, BEHIND GREEN) ================= */}
        <g className="svg-folder-reveal svg-folder-reveal--4">
        <g className="svg-folder-float svg-folder-float--4">
        <g className="svg-folder-group" filter="url(#folderShadow)" transform="rotate(4 985 215)">
          {/* Purple back plate */}
          <path
            d="M824 54 C824 40 835 29 849 29 L950 29 C962 29 972 37 979 47 L986 54 L1116 54 C1130 54 1141 65 1141 79 L1141 334 C1141 348 1130 359 1116 359 L849 359 C835 359 824 348 824 334 Z"
            fill="url(#purpleBack)"
          />

          {/* 3 Stepped white document sheets */}
          <g filter="url(#paperShadow)">
            <rect x="862" y="64" width="240" height="170" rx="14" fill="#FFFFFF" />
            <rect x="886" y="76" width="140" height="8" rx="4" fill="#E2E8F0" />

            <rect x="848" y="88" width="262" height="180" rx="14" fill="#FFFFFF" />
            <rect x="872" y="102" width="170" height="8" rx="4" fill="#E2E8F0" />

            <rect x="836" y="114" width="286" height="180" rx="14" fill="#FFFFFF" />
            <rect x="860" y="128" width="180" height="8" rx="4" fill="#E2E8F0" />
            <rect x="860" y="144" width="150" height="8" rx="4" fill="#E2E8F0" />
          </g>

          {/* Media photo card tucked inside right pocket */}
          <g transform="rotate(14 1030 220)" filter="url(#paperShadow)">
            <rect x="936" y="150" width="178" height="118" rx="14" fill="url(#mediaSky)" />
            {/* Stylized avatar/graphic inside media card */}
            <circle cx="972" cy="188" r="14" fill="#F43F5E" />
            <rect x="968" y="198" width="8" height="22" rx="4" fill="#FDE047" />
            <circle cx="1040" cy="196" r="24" fill="#FDE68A" />
            <path d="M1014 188 C1018 164 1062 164 1066 190 C1054 176 1026 176 1014 188 Z" fill="#0F172A" />
            <path d="M1006 250 C1014 222 1068 222 1076 250 Z" fill="#1E293B" />
          </g>

          {/* Iridescent Mint-to-Rose Frosted Front Pocket */}
          <path
            d="M838 148 C838 136 848 128 860 128 L972 132 C990 132 1002 108 1022 108 L1118 112 C1131 112 1141 123 1141 136 L1141 334 C1141 348 1130 359 1116 359 L849 359 C835 359 824 348 824 334 Z"
            fill="url(#orchidFront)"
          />
          <path
            d="M842 139 C847 132 854 130 862 130 L972 134 C990 134 1002 110 1022 110 L1118 114 C1126 114 1134 118 1138 125"
            stroke="#FFFFFF"
            strokeWidth="2"
            strokeOpacity="0.6"
            fill="none"
          />
        </g>
        </g>
        </g>

        {/* ================= 3. FOREST / FROSTED GREEN FOLDER (CENTER-RIGHT, FOREGROUND) ================= */}
        <g className="svg-folder-reveal svg-folder-reveal--3">
        <g className="svg-folder-float svg-folder-float--3">
        <g className="svg-folder-group" filter="url(#folderShadow)" transform="rotate(6 718 245)">
          {/* Deep emerald back plate + left tab */}
          <path
            d="M558 84 C558 70 569 59 583 59 L678 59 C690 59 700 67 707 76 L714 84 L868 84 C882 84 893 95 893 109 L893 360 C893 374 882 385 868 385 L583 385 C569 385 558 374 558 360 Z"
            fill="url(#greenBack)"
          />

          {/* Crisp white document sheet */}
          <g filter="url(#paperShadow)">
            <rect x="576" y="114" width="298" height="220" rx="16" fill="#FFFFFF" />
            <rect x="606" y="138" width="94" height="10" rx="5" fill="#E2E8F0" />
            <rect x="710" y="138" width="132" height="10" rx="5" fill="#E2E8F0" />
            <rect x="606" y="160" width="236" height="10" rx="5" fill="#E2E8F0" />
          </g>

          {/* Soft blue dot blurred behind the frosted mint front */}
          <circle cx="604" cy="316" r="18" fill="#3B82F6" opacity="0.65" filter="url(#softBlur)" />

          {/* Frosted Mint-Emerald Front Pocket */}
          <path
            d="M558 170 C558 157 568 147 581 147 L668 147 C687 147 698 166 718 166 L870 166 C883 166 893 176 893 189 L893 360 C893 374 882 385 868 385 L583 385 C569 385 558 374 558 360 Z"
            fill="url(#greenFront)"
          />
          <path
            d="M562 160 C566 153 574 149 583 149 L668 149 C686 149 698 168 718 168 L870 168 C879 168 886 172 890 178"
            stroke="#ECFDF5"
            strokeWidth="2.5"
            strokeOpacity="0.7"
            fill="none"
          />
        </g>
        </g>
        </g>
      </svg>
    </div>
  );
}
