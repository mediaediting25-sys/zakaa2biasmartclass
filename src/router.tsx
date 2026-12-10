import { MutationCache, QueryClient } from "@tanstack/react-query";
import { emitAiLimit } from "./lib/ai-limit";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // A mutation that fails because the teacher hit an AI limit opens the upgrade / top-up dialog.
  const queryClient = new QueryClient({
    mutationCache: new MutationCache({ onError: (error) => { emitAiLimit(error); } }),
    // كل الشاشات بتحدّث نفسها: المعلم بينشر وولي الأمر أو الطالب فاتح الصفحة، فمش معقول حد يعمل ريفريش يدوي.
    // القيم دي بتتطبق على كل استعلام، وأي استعلام عنده إعداد خاص بيه بيفضل محتفظ بيه.
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: true, // لما التاب يرجع للتركيز
        refetchOnReconnect: true, // لما الشبكة ترجع
        refetchOnMount: "always", // أول ما الشاشة تفتح، حتى لو البيانات في الكاش
        staleTime: 30_000, // أي بيانات أقدم من 30 ثانية بتتقرأ من جديد
        refetchInterval: 60_000, // وكل دقيقة طول ما التاب مفتوح، عشان اللي بينشر بره الشاشة يظهر
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
