import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import type { PropsWithChildren } from 'react';
import { useState } from 'react';

export function AppProviders({ children }: PropsWithChildren) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            staleTime: 30_000,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ConfigProvider
        theme={{
          token: {
            colorPrimary: '#242424',
            colorPrimaryHover: '#000000',
            colorPrimaryActive: '#000000',
            borderRadius: 10,
            colorText: '#1f2329',
            colorBgBase: '#f7f7f7',
            colorBgContainer: '#ffffff',
            colorBorder: '#e1e1e1',
            fontFamily:
              '"Avenir Next", "Noto Sans SC", "PingFang SC", sans-serif',
          },
        }}
      >
        <AntApp>{children}</AntApp>
      </ConfigProvider>
    </QueryClientProvider>
  );
}
