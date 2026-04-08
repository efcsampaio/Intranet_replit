interface LogoK2Props {
  className?: string;
  variant?: 'light' | 'dark';
}

const LogoK2 = ({ className = "", variant = 'dark' }: LogoK2Props) => {
  const color = variant === 'light' ? '#FFFFFF' : '#003366';

  return (
    <svg
      viewBox="0 0 200 60"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* K2 Text */}
      <text
        x="10"
        y="44"
        fontFamily="Inter, system-ui, sans-serif"
        fontWeight="800"
        fontSize="42"
        fill={color}
        letterSpacing="-1"
      >
        K2
      </text>
      {/* Network text */}
      <text
        x="82"
        y="28"
        fontFamily="Inter, system-ui, sans-serif"
        fontWeight="600"
        fontSize="14"
        fill={color}
        opacity="0.9"
        letterSpacing="3"
      >
        NETWORK
      </text>
      {/* Accent line */}
      <rect x="82" y="34" width="50" height="2" rx="1" fill={variant === 'light' ? '#00D9A3' : '#00D9A3'} />
    </svg>
  );
};

export default LogoK2;
