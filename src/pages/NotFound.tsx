import { useLocation } from "react-router-dom";
import { useEffect } from "react";
import { pageBgClass, glassCardClass } from "@/lib/theme";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className={pageBgClass + " flex items-center justify-center"}>
      <div className={glassCardClass + " text-center max-w-sm"}>
        <h1 className="mb-4 text-5xl font-bold text-slate-50">404</h1>
        <p className="mb-4 text-lg text-slate-400">Página não encontrada</p>
        <a href="/" className="text-cyan-400 underline hover:text-cyan-300 transition-colors text-sm">
          Voltar ao início
        </a>
      </div>
    </div>
  );
};

export default NotFound;
