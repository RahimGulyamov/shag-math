import katex from "katex";
export function MathText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\$\$[\s\S]*?\$\$|\$[^$]+\$)/g).map((part, i) => {
        if (part.startsWith("$")) {
          const display = part.startsWith("$$");
          return (
            <span
              key={i}
              className={display ? "math-block" : "math-inline"}
              dangerouslySetInnerHTML={{
                __html: katex.renderToString(
                  part.slice(display ? 2 : 1, display ? -2 : -1),
                  {
                    throwOnError: false,
                    displayMode: display,
                    trust: false,
                    strict: "ignore",
                    maxExpand: 500,
                  },
                ),
              }}
            />
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}
