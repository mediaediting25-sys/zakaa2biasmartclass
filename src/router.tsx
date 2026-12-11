import { MutationCache, QueryClient } from "@tanstack/react-query";
import { emitAiLimit } from "./lib/ai-limit";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // A mutation that fails because the teacher hit an AI limit opens the upgrade / top-up dialog.
  const queryClient = new QueryClient({
    mutationCache: new MutationCache({ onError: (error) => { emitAiLimit(error); } }),
    // كل الشاشات بتحدّث نفسها: المعلم بينشر وولي الأمر أو الطالب فاتح الصفحة، فمش معقول حد يعمل ريفريش يدوي.
    // القيم دي هي المكان الوحيد لسياسة التحديث: أي استعلام جديد بيورثها من غير ما يكتب حاجة،
    // وأي استعلام عنده إعداد خاص بيه بيفضل محتفظ بيه.
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: "always", // الرجوع للتاب بيريفريش دايمًا، حتى لو البيانات أحدث من 30 ثانية
        refetchOnReconnect: "always", // والشبكة لما ترجع، نفس الحكاية
        refetchOnMount: "always", // أول ما الشاشة تفتح، حتى لو البيانات في الكاش
        staleTime: 30_000, // أي بيانات أقدم من 30 ثانية بتتقرأ من جديد
        refetchInterval: 60_000, // وكل دقيقة طول ما التاب مفتوح، عشان اللي بينشر بره الشاشة يظهر
        refetchIntervalInBackground: false, // الريفريش الدوري بيقف والتاب في الخلفية عشان مايضربش الداتابيز، والرجوع بيريفريش على طول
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
