import { createFileRoute, redirect } from "@tanstack/react-router";

// The app opens on the dashboard; the signed-in layout sends visitors to /login when needed.
export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard" });
  },
});
