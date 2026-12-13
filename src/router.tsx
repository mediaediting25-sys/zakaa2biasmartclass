import { MutationCache, QueryClient } from "@tanstack/react-query";
import { emitAiLimit } from "./lib/ai-limit";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // A mutation that fails because the teacher hit an AI limit opens the upgrade / top-up dialog.
  const queryClient = new QueryClient({
    mutationCache: new MutationCache({ onError: (error) => { emitAiLimit(error); } }),
    // كل الشاشات بتحدّث نفسها: المعلم بينشر وولي الأمر أو الطالب فاتح الصفحة، فمش معقول حد يعمل ريفريش يدوي.
    // التحديث الدوري بقى مسؤولية useLiveStamp (طلب واحد صغير كل ٢٥ ثانية، وبيريفريش بس لما يحصل تغيير فعلي).
    // هنا بنخلي البيانات تعيش أطول، فالتنقل بين الشاشات مش بيعيد كل الاستعلامات من الأول.
    // الاستعلامات اللي محتاجة تبقى لايف بسرعة (الإشعارات والمحاولات) عندها refetchInterval بتاعها في مكوّنها.
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: "always", // الرجوع للتاب بيريفريش، بس لو البيانات عدّت الـstaleTime
        refetchOnReconnect: "always", // والشبكة لما ترجع، نفس الحكاية
        refetchOnMount: true, // الشاشة بتقرأ من الكاش لو البيانات لسه طازة، وبتقرأ من جديد لو بايتة
        staleTime: 120_000, // دقيقتين: البصمة هي اللي بتقول إن فيه تغيير، مش الساعة
        refetchInterval: false, // مفيش بول على كل استعلام؛ البول بقى واحد ومجمّع
        refetchIntervalInBackground: false, // ومفيش أي بول والتاب في الخلفية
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
