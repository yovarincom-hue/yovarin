'use client';

import React from 'react';

export default function LuxuryLogo({ size = 'md', showSubtitle = true }) {
  const iconSizes = {
    sm: 'w-8 h-8',
    md: 'w-10 h-10',
    lg: 'w-12 h-12',
  };

  const svgSizes = {
    sm: 'w-6 h-6',
    md: 'w-7 h-7',
    lg: 'w-8 h-8',
  };

  const textSizes = {
    sm: 'text-sm',
    md: 'text-xl',
    lg: 'text-2xl',
  };

  return (
    <div className="flex items-center gap-3 group select-none">
      <div className={`${iconSizes[size]} relative rounded-2xl p-[1.5px] bg-gradient-to-br from-gold-100 via-gold-500 to-amber-800 shadow-lg shadow-amber-900/20 group-hover:shadow-gold-500/35 group-hover:scale-105 transition-all duration-300`}>
        <div className="w-full h-full bg-[#f8f3e5] dark:bg-[#080b12] rounded-[14px] flex items-center justify-center relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-gold-500/15 via-transparent to-emerald-500/10 dark:from-gold-300/10 pointer-events-none" />
          <svg
            className={svgSizes[size]}
            viewBox="0 0 64 64"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <text
              x="8"
              y="39"
              className="fill-[#8a642c] dark:fill-[#d9b671]"
              fontFamily="Georgia, 'Times New Roman', serif"
              fontSize="40"
              fontWeight="500"
            >
              S
            </text>
            <text
              x="30"
              y="55"
              className="fill-[#5d431d] dark:fill-[#fff0c2]"
              fontFamily="Georgia, 'Times New Roman', serif"
              fontSize="40"
              fontWeight="500"
            >
              A
            </text>
            <path d="M32 33l4 4-4 4-4-4z" fill="#10b981" stroke="#fff0c2" strokeWidth="1" />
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
