'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { ROLE_HOME, useMe } from '@/lib/auth';

export default function Index() {
  const { data: me, isLoading } = useMe();
  const router = useRouter();
  useEffect(() => {
    if (!isLoading) router.replace(me ? ROLE_HOME[me.role] : '/login');
  }, [me, isLoading, router]);
  return null;
}
