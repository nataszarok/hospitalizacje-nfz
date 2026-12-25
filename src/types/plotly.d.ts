declare module "plotly.js-dist-min" {
  const Plotly: {
    react: (element: HTMLElement, data: unknown[], layout: object, config?: object) => Promise<void>;
    relayout: (element: HTMLElement, update: object) => Promise<void>;
    restyle: (
      element: HTMLElement,
      update: object,
      traceIndices?: number[],
    ) => Promise<void>;
    purge: (element: HTMLElement) => void;
    Plots: { resize: (element: HTMLElement) => void };
  };
  export default Plotly;
}
