import React from 'react';

export default function BrandMark({ size = 40, animated = false, inverse = false, className = '' }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
    >
      <path fill={inverse ? '#62E5B3' : '#087759'} d="M25 3h14c13 0 23 10 23 23v5c0 14-10 24-24 24H24L8 63l2-15C5 44 2 38 2 30v-4C2 13 12 3 25 3Z" />
      <path className={animated ? 'zb-stroke' : undefined} pathLength="1" d="M19 18h26L19 40h26" stroke={inverse ? '#0F2A24' : 'white'} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="45" cy="40" r="6.5" fill={inverse ? '#0F2A24' : '#67F7AD'} stroke={inverse ? '#62E5B3' : '#087759'} strokeWidth="3" />
    </svg>
  );
}
