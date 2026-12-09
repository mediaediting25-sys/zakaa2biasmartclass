import { MutationCache, QueryClient } from "@tanstack/react-query";
import { emitAiLimit } from "./lib/ai-limit";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // A mutation that fails because the teacher hit an AI limit opens the upgrade / top-up dialog.
  const queryClient = new QueryClient({ mutationCache: new MutationCache({ onError: (error) => { emitAiLimit(error); } }) });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
