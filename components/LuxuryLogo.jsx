'use client';

import React from 'react';

export default function LuxuryLogo({ size = 'md', showSubtitle = true }) {
  const iconSizes = {
    sm: 'w-8 h-8',
    md: 'w-10 h-10',
    lg: 'w-12 h-12',
  };

  const svgSizes = {
    sm: 'w-5 h-5',
    md: 'w-6 h-6',
    lg: 'w-7 h-7',
  };

  const textSizes = {
    sm: 'text-base',
    md: 'text-xl',
    lg: 'text-2xl',
  };

  return (
    <div className="flex items-center gap-3 group select-none">
      <div className={`${iconSizes[size]} relative rounded-2xl p-[1.5px] bg-gradient-to-br from-gold-200 via-gold-500 to-emerald-500 shadow-lg shadow-gold-500/25 group-hover:shadow-emerald-500/35 group-hover:scale-105 transition-all duration-300`}>
        <div className="w-full h-full bg-slate-950 dark:bg-obsidian-950 rounded-[14px] flex items-center justify-center relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-emerald-400/15 via-transparent to-gold-500/10 pointer-events-none" />
          <svg
            className={svgSizes[size]}
            viewBox="0 0 64 64"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <path
              d="M47 19c-4-4-9-6-15-6-9 0-15 5-15 12 0 6 5 9 15 11 10 2 15 5 15 12 0 7-7 12-17 12-7 0-13-2-18-7"
              stroke="#34d399"
              strokeWidth="6"
              strokeLinecap="round"
            />
            <circle cx="46.5" cy="19" r="3" fill="#d9b671" />
          </svg>
        </div>
      </div>

      <div className="flex flex-col">
        <div className="flex items-center gap-1.5 leading-none">
          <span className={`${textSizes[size]} font-bold tracking-[0.1em] font-sans uppercase text-slate-900 dark:text-white transition-colors`}>
            Softagenz
          </span>
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 ml-0.5" />
        </div>
        {showSubtitle && (
          <span className="text-[9px] uppercase tracking-[0.28em] text-gold-700 dark:text-gold-400 font-mono font-bold mt-1">
            Software &bull; Systems &bull; Strategy
          </span>
        )}
      </div>
    </div>
  );
}
