import { Columns3, PanelTop } from 'lucide-react';
import type { LayoutMode } from '../../../../contracts/domain';

export function LayoutSwitch({
  mode,
  disabled,
  onChange,
}: {
  mode: LayoutMode;
  disabled: boolean;
  onChange(mode: LayoutMode): void;
}) {
  return (
    <div className="layout-switch" role="group" aria-label="阅读布局">
      <button
        aria-label="顶部阅读"
        aria-pressed={mode === 'top'}
        disabled={disabled}
        title="导航移至顶部，按需展开文章列表"
        onClick={() => onChange('top')}
      >
        <PanelTop size={13} /> 顶部阅读
      </button>
      <button
        aria-label="三栏浏览"
        aria-pressed={mode === 'columns'}
        disabled={disabled}
        title="并排显示导航、文章列表与阅读器"
        onClick={() => onChange('columns')}
      >
        <Columns3 size={13} /> 三栏浏览
      </button>
    </div>
  );
}
