import logoLight from "@/assets/logo-k2-white.png";
import logoDark from "@/assets/logo-k2-dark.png";

interface LogoK2Props {
  className?: string;
  variant?: 'light' | 'dark';
}

const LogoK2 = ({ className = "", variant = 'dark' }: LogoK2Props) => {
  const src = variant === 'light' ? logoLight : logoDark;
  const alt = "K2 Network";

  return (
    <img src={src} alt={alt} className={className} />
  );
};

export default LogoK2;
