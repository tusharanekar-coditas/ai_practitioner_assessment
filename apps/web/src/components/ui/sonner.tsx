import { Toaster as Sonner, type ToasterProps } from 'sonner';

/** shadcn/ui toast (Sonner). Use `toast.success(...)` from `sonner` to show one. */
function Toaster(props: ToasterProps) {
  return <Sonner position="bottom-right" richColors closeButton {...props} />;
}

export { Toaster };
