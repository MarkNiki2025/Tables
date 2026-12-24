import type { User } from '@gridly/shared/contracts';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type Query,
  type QueryClient,
} from '@tanstack/react-query';
import { onSessionChange } from '@entities/http';
import { login, logout, register, restoreSession, updateProfile } from '@entities/user/api';

const SESSION_KEY = ['session'];

export function connectSession(queryClient: QueryClient): () => void {
  return onSessionChange((user) => {
    const previous = queryClient.getQueryData<User | null>(SESSION_KEY);
    queryClient.setQueryData<User | null>(SESSION_KEY, user);
    if (!previous || previous.id === user?.id) return;

    const isUserData = ({ queryKey }: Query) => queryKey[0] !== SESSION_KEY[0];
    if (user) {
      void queryClient.resetQueries({ predicate: isUserData });
      return;
    }
    for (const query of queryClient.getQueryCache().findAll({ predicate: isUserData })) {
      query.reset();
    }
  });
}

export function useSession() {
  return useQuery({
    queryKey: SESSION_KEY,
    queryFn: restoreSession,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    retryOnMount: false,
  });
}

export function useLogin() {
  return useMutation({ mutationFn: login });
}

export function useRegister() {
  return useMutation({ mutationFn: register });
}

export function useLogout() {
  return useMutation({ mutationFn: logout });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateProfile,
    onSuccess: (updated) => {
      queryClient.setQueryData<User | null>(SESSION_KEY, (current) =>
        current?.id === updated.id ? updated : current,
      );
    },
  });
}
