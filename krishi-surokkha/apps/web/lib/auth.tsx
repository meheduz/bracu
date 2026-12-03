'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { api, ApiError, type Me, type Role } from './api';
import { clearOfflineData } from './offline';

export const ROLE_HOME: Record<Role, string> = {
  super_admin: '/admin', admin: '/admin', officer: '/officer', specialist: '/specialist', lab_technician: '/lab', farmer: '/farmer',
};

export function useMe() {
  return useQuery<Me | null>({
    queryKey: ['me'],
    queryFn: () => api<Me>('/auth/me').catch((e) => { if (e instanceof ApiError && e.status === 401) return null; throw e; }),
    staleTime: 60_000,
  });
}

export function useLogout() {
  const qc = useQueryClient();
  const router = useRouter();
  return async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    qc.clear();
    clearOfflineData();
    router.replace('/login');
  };
}

export const can = (me: Me | null | undefined, perm: string) => !!me?.permissions.includes(perm);
