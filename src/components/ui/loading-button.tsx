'use client';

import * as React from 'react';
import { Button, type ButtonProps } from '@/components/ui/button';

export interface LoadingButtonProps extends ButtonProps {
  loading?: boolean;
  loadingText?: string;
}

export function LoadingButton({
  loading = false,
  loadingText,
  children,
  ...props
}: LoadingButtonProps) {
  return (
    <Button loading={loading} loadingText={loadingText} {...props}>
      {children}
    </Button>
  );
}
