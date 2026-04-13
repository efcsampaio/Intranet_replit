import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { profilesService, type UpdateProfileInput } from "@/services/profiles";

export function useProfiles() {
  return useQuery({
    queryKey: ["profiles_all"],
    queryFn: () => profilesService.listAll(),
    staleTime: 2 * 60 * 1000,
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpdateProfileInput) => profilesService.update(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["profiles_all"] });
    },
  });
}
