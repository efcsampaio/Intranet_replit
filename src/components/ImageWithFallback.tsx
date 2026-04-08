import { useState } from "react";

interface ImageWithFallbackProps {
  src: string;
  alt: string;
  className?: string;
  fallbackColor?: string;
}

const ImageWithFallback = ({ src, alt, className = "", fallbackColor = "bg-muted" }: ImageWithFallbackProps) => {
  const [error, setError] = useState(false);

  if (error) {
    return (
      <div className={`flex items-center justify-center ${fallbackColor} ${className}`}>
        <span className="text-xs text-muted-foreground">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      className={className}
      onError={() => setError(true)}
    />
  );
};

export default ImageWithFallback;
