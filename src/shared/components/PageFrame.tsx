import { Flex, Typography } from 'antd';
import type { PropsWithChildren, ReactNode } from 'react';

interface PageFrameProps extends PropsWithChildren {
  title: string;
  description: string;
  actions?: ReactNode;
}

export function PageFrame({
  title,
  description,
  actions = null,
  children,
}: PageFrameProps) {
  return (
    <section className="page-frame">
      <Flex className="page-heading" justify="space-between" align="end" gap={24}>
        <div>
          <Typography.Title level={2}>{title}</Typography.Title>
          <Typography.Paragraph>{description}</Typography.Paragraph>
        </div>
        {actions}
      </Flex>
      {children}
    </section>
  );
}
