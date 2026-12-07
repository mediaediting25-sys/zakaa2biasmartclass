import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

// The toast surface is dark in every palette (the cyber palette forces it), while sonner's own text
// colour comes from its light-theme --normal-text, so the message was near-black on a near-black
// background. The toast now carries its own dark surface and a yellow-green text: 14.4:1 contrast.
const TOAST_BACKGROUND = "#0f1b21";
const TOAST_TEXT = "#e6f26b";
const TOAST_BORDER = "rgba(230, 242, 107, 0.35)";

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      toastOptions={{
        style: {
          background: TOAST_BACKGROUND,
          color: TOAST_TEXT,
          border: `1px solid ${TOAST_BORDER}`,
        },
        classNames: {
          toast: "group toast group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-[#c8d89a]",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
