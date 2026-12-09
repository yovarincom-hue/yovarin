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
              d="M47 12H31c-9 0-15 5-15 12 0 6 4 9 14 11l8 2c9 2 13 5 13 12 0 7-6 12-15 12H17"
              stroke="#34d399"
              strokeWidth="5.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path d="M20 49h8" stroke="#d9b671" strokeWidth="2" strokeLinecap="round" />
            <circle cx="47" cy="12" r="3" fill="#d9b671" />
            <circle cx="17" cy="61" r="2" fill="#6ee7b7" />
          </svg>
        </div>
      </div>

      <div className="flex flex-col">
        <div className="flex items-center gap-1.5 leading-none">
          <span className={`${textSizes[size]} font-bold tracking-tight font-sans text-slate-900 dark:text-white transition-colors`}>
            Soft<span className="text-emerald-600 dark:text-emerald-400">agenz</span>
          </span>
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
