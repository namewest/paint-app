import React from 'react';
import { Pen, Eraser, Sparkles } from 'lucide-react';
import { ToolType } from '../types';

interface FloatingUIProps {
  isOpen: boolean;
  activeTool: ToolType;
  activeColor: string;
  activeSize: number;
  hoveredElementId: string | null;
  hoverProgress: number; // 0 to 1
  onSelectTool: (tool: ToolType) => void;
  onSelectColor: (color: string) => void;
  onSelectSize: (size: number) => void;
}

const COLORS = [
  { value: '#ef4444', label: '红色/Red', name: 'color-#ef4444' },
  { value: '#3b82f6', label: '蓝色/Blue', name: 'color-#3b82f6' },
  { value: '#10b981', label: '绿色/Green', name: 'color-#10b981' },
  { value: '#f59e0b', label: '黄色/Yellow', name: 'color-#f59e0b' },
  { value: '#8b5cf6', label: '紫色/Purple', name: 'color-#8b5cf6' },
  { value: '#ffffff', label: '白色/White', name: 'color-#ffffff' },
];

const SIZES = [
  { value: 4, label: '小 / Thin (4px)', name: 'size-4' },
  { value: 12, label: '中 / Medium (12px)', name: 'size-12' },
  { value: 24, label: '大 / Thick (24px)', name: 'size-24' },
  { value: 48, label: '粗 / Extra (48px)', name: 'size-48' },
];

export const FloatingUI: React.FC<FloatingUIProps> = ({
  isOpen,
  activeTool,
  activeColor,
  activeSize,
  hoveredElementId,
  hoverProgress,
  onSelectTool,
  onSelectColor,
  onSelectSize,
}) => {
  if (!isOpen) return null;

  // Render circular loading arc properties
  const radius = 16;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (hoverProgress * circumference);

  return (
    <div 
      id="floating-ui-panel"
      className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-slate-950/95 backdrop-blur-2xl border-2 border-slate-800 rounded-[32px] p-6 shadow-2xl w-[92%] max-w-md text-white select-none z-40 transition-all duration-300 animate-fade-in shadow-emerald-500/5"
    >
      {/* Header section (Compact) */}
      <div className="text-center mb-5 border-b border-slate-900 pb-4">
        <h2 className="text-base font-bold tracking-tight bg-gradient-to-r from-emerald-400 to-teal-300 bg-clip-text text-transparent flex justify-center items-center gap-2">
          <Sparkles className="w-5 h-5 text-emerald-400 animate-pulse" />
          隔空控制面板
        </h2>
        <p className="text-[11px] text-slate-400 mt-1 font-medium">
          食指对准悬停 <span className="text-emerald-400 font-bold bg-emerald-500/10 px-1.5 py-0.5 rounded-md">0.55秒</span> 精确锁定。手撑开 0.5秒 可瞬关。
        </p>
      </div>

      <div className="flex flex-col gap-5">
        {/* Tool Row */}
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest pl-1">选择工具 / Tool</span>
          <div className="grid grid-cols-2 gap-3">
            <button
              id="tool-pen"
              data-gesture-item="tool-pen"
              onClick={() => onSelectTool('pen')}
              className={`flex items-center justify-center gap-2 py-3 rounded-2xl border-2 transition-all cursor-pointer ${
                activeTool === 'pen'
                  ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300 shadow-lg shadow-emerald-500/10'
                  : 'bg-slate-900 border-slate-800 hover:bg-slate-850 hover:border-slate-700 text-slate-300'
              } ${hoveredElementId === 'tool-pen' ? 'ring-4 ring-emerald-400 scale-102 border-transparent' : ''}`}
            >
              <Pen className="w-4 h-4" />
              <span className="text-xs font-bold">写字笔 (Pen)</span>
            </button>

            <button
              id="tool-eraser"
              data-gesture-item="tool-eraser"
              onClick={() => onSelectTool('eraser')}
              className={`flex items-center justify-center gap-2 py-3 rounded-2xl border-2 transition-all cursor-pointer ${
                activeTool === 'eraser'
                  ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300 shadow-lg shadow-emerald-500/10'
                  : 'bg-slate-900 border-slate-800 hover:bg-slate-850 hover:border-slate-700 text-slate-300'
              } ${hoveredElementId === 'tool-eraser' ? 'ring-4 ring-emerald-400 scale-102 border-transparent' : ''}`}
            >
              <Eraser className="w-4 h-4" />
              <span className="text-xs font-bold">橡皮擦 (Eraser)</span>
            </button>
          </div>
        </div>

        {/* Color Row Redesigned as dynamic wide 3-column grid */}
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest pl-1">选择笔触颜色 / Color</span>
          <div className="grid grid-cols-3 gap-3">
            {COLORS.map((color) => (
              <button
                key={color.value}
                id={color.name}
                data-gesture-item={color.name}
                onClick={() => onSelectColor(color.value)}
                className={`flex items-center gap-2 p-2.5 rounded-xl border-2 transition-all cursor-pointer ${
                  activeColor === color.value && activeTool === 'pen'
                    ? 'border-white bg-slate-900 shadow-lg'
                    : 'border-slate-800/80 bg-slate-900/60 hover:border-slate-700 hover:bg-slate-850'
                } ${hoveredElementId === color.name ? 'ring-4 ring-emerald-400 scale-102 border-transparent' : ''}`}
              >
                <div 
                  className="w-5 h-5 rounded-full border border-white/20 flex-shrink-0 flex items-center justify-center"
                  style={{ backgroundColor: color.value }}
                >
                  {activeColor === color.value && activeTool === 'pen' && (
                    <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color.value === '#ffffff' ? '#000000' : '#ffffff' }} />
                  )}
                </div>
                <span className="text-[10px] font-bold text-slate-200 truncate">{color.label.split('/')[0]}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Thickness Row Redesigned as massive responsive 2-column grid */}
        <div className="flex flex-col gap-2 pt-2 border-t border-slate-900">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest pl-1">笔与橡皮粗细 / Stroke Size</span>
          <div className="grid grid-cols-2 gap-3">
            {SIZES.map((size) => (
              <button
                key={size.value}
                id={size.name}
                data-gesture-item={size.name}
                onClick={() => onSelectSize(size.value)}
                className={`flex items-center justify-start gap-3 p-3 rounded-2xl border-2 transition-all cursor-pointer ${
                  activeSize === size.value
                    ? 'bg-teal-500/10 border-teal-500 text-teal-300'
                    : 'bg-slate-900 border-slate-800/80 hover:bg-slate-850'
                } ${hoveredElementId === size.name ? 'ring-4 ring-emerald-400 scale-102 border-transparent' : ''}`}
              >
                <div 
                  className="rounded-full flex-shrink-0 border border-white/10"
                  style={{ 
                    width: `${Math.min(16, Math.max(6, size.value / 2.2))}px`, 
                    height: `${Math.min(16, Math.max(6, size.value / 2.2))}px`,
                    backgroundColor: activeTool === 'pen' ? activeColor : '#94a3b8'
                  }}
                />
                <span className="text-[11.5px] font-bold">{size.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Floating Interactive Hover Progress Display */}
      {hoveredElementId && hoverProgress > 0 && (
        <div className="absolute -bottom-14 left-1/2 -translate-x-1/2 bg-slate-800/95 border border-slate-700 font-mono text-[10px] py-1 px-2.5 rounded-full flex items-center gap-1.5 shadow-lg animate-bounce">
          <svg className="w-4 h-4 -rotate-90">
            <circle
              cx="8"
              cy="8"
              r="6"
              className="stroke-slate-600 fill-none"
              strokeWidth="2"
            />
            <circle
              cx="8"
              cy="8"
              r="6"
              className="stroke-emerald-400 fill-none transition-all duration-75"
              strokeWidth="2"
              strokeDasharray={2 * Math.PI * 6}
              strokeDashoffset={2 * Math.PI * 6 - (hoverProgress * 2 * Math.PI * 6)}
            />
          </svg>
          <span className="whitespace-nowrap">锁定中... {Math.round(hoverProgress * 100)}%</span>
        </div>
      )}
    </div>
  );
};
