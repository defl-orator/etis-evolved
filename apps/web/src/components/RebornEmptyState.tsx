import type { ReactNode } from 'react';
import { MagnifyingGlass } from '@phosphor-icons/react';

interface RebornEmptyStateProps {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
}

/** Единая карточка пустого состояния в стиле ЕТИС REBORN. */
export function RebornEmptyState({ icon, title, subtitle }: RebornEmptyStateProps) {
  return (
    <div className="reborn-card reborn-empty-state">
      <div className="reborn-empty-icon">
        {icon ?? <MagnifyingGlass size={42} weight="regular" />}
      </div>
      <div className="reborn-empty-title">{title}</div>
      {subtitle && <div className="reborn-empty-subtitle">{subtitle}</div>}
    </div>
  );
}
