import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface NewsItem {
  title: string;
  link: string;
  description: string;
  pubDate: string;
  image: string | null;
  category: string | null;
}

export function useTelesinteseNews() {
  return useQuery<NewsItem[]>({
    queryKey: ["telesintese-news"],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("telesintese-news", {
        body: {},
      });
      if (error) throw error;
      return (data as { items: NewsItem[] })?.items ?? [];
    },
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}
