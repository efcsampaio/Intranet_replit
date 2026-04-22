// Patch para incompatibilidade entre recharts 2.x e @types/react 18.3.23+
// Os componentes do recharts são declarados como `class extends React.Component<Props>`
// (sem o parâmetro State), o que conflita com os novos tipos do React.
// Re-declaramos como FC<any> para destravar a tipagem JSX.
declare module "recharts" {
  import type { FC } from "react";

  export const XAxis: FC<any>;
  export const YAxis: FC<any>;
  export const ZAxis: FC<any>;
  export const Tooltip: FC<any>;
  export const Legend: FC<any>;
  export const Bar: FC<any>;
  export const Line: FC<any>;
  export const Area: FC<any>;
  export const Pie: FC<any>;
  export const Cell: FC<any>;
  export const Scatter: FC<any>;
  export const Radar: FC<any>;
  export const RadialBar: FC<any>;
  export const Brush: FC<any>;
  export const ReferenceLine: FC<any>;
  export const ReferenceDot: FC<any>;
  export const ReferenceArea: FC<any>;
  export const ErrorBar: FC<any>;
  export const LabelList: FC<any>;
  export const Label: FC<any>;
  export const CartesianGrid: FC<any>;
  export const CartesianAxis: FC<any>;
  export const PolarGrid: FC<any>;
  export const PolarAngleAxis: FC<any>;
  export const PolarRadiusAxis: FC<any>;
  export const Customized: FC<any>;
  export const Cross: FC<any>;
  export const Curve: FC<any>;
  export const Dot: FC<any>;
  export const Polygon: FC<any>;
  export const Rectangle: FC<any>;
  export const Sector: FC<any>;
  export const Surface: FC<any>;
  export const Symbols: FC<any>;
  export const Text: FC<any>;
  export const Trapezoid: FC<any>;
  export const Layer: FC<any>;
}
