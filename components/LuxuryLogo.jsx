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
    sm: 'text-sm',
    md: 'text-xl',
    lg: 'text-2xl',
  };

  return (
    <div className="flex items-center gap-3 group select-none">
      <div className={`${iconSizes[size]} relative rounded-2xl p-[1.5px] bg-gradient-to-br from-gold-100 via-gold-500 to-amber-800 shadow-lg shadow-amber-900/20 group-hover:shadow-gold-500/35 group-hover:scale-105 transition-all duration-300`}>
        <div className="w-full h-full bg-[#080b12] rounded-[14px] flex items-center justify-center relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-gold-300/10 via-transparent to-emerald-500/10 pointer-events-none" />
          <svg
            className={svgSizes[size]}
            viewBox="0 0 64 64"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <path
              d="M46 17c-4-4-9-6-15-6-9 0-15 5-15 12 0 6 5 9 14 11l5 1c8 2 12 5 12 11 0 7-6 12-15 12-7 0-13-3-17-7"
              stroke="#e8c879"
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path d="M32 26l5.5 6-5.5 6-5.5-6z" fill="#10b981" stroke="#fff0c2" strokeWidth="1" />
            <circle cx="30.5" cy="30.5" r="1" fill="#fff" />
          </svg>
        </div>
      </div>

      <div className="flex flex-col">
        <div className="flex items-center leading-none">
          <span className={`${textSizes[size]} font-semibold tracking-[0.12em] font-serif uppercase text-slate-900 dark:text-white transition-colors`}>
            Soft<span className="text-gold-700 dark:text-gold-300">agenz</span>
          </span>
        </div>
        {showSubtitle && (
          <span className="text-[8px] uppercase tracking-[0.22em] text-gold-700 dark:text-gold-400 font-mono font-bold mt-1">
            Software &bull; Systems &bull; Strategy
          </span>
        )}
      </div>
    </div>
  );
}
