/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import {
  Folder,
  FolderOpen,
  ChevronRight,
  ChevronDown,
  Search,
  Layers,
  Minimize2,
  Maximize2,
  Check,
  AlertCircle,
  X,
} from 'lucide-react';
import { DriveFolder } from '../types';

interface TreeNode {
  id: string;
  name: string;
  parents?: string[];
  children: TreeNode[];
}

interface FolderTreeProps {
  folders: DriveFolder[];
  selectedFolderId: string;
  onSelectFolder: (id: string, name: string) => void;
}

export default function FolderTree({ folders, selectedFolderId, onSelectFolder }: FolderTreeProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedFolderIds, setExpandedFolderIds] = useState<Record<string, boolean>>({});

  const folderById = useMemo(() => {
    const map: Record<string, DriveFolder> = {};
    folders.forEach((f) => {
      map[f.id] = f;
    });
    return map;
  }, [folders]);

  const selectedFolderPath = useMemo(() => {
    if (!selectedFolderId) return '';
    const segments: string[] = [];
    const visited = new Set<string>();
    let currentId: string | undefined = selectedFolderId;

    while (currentId && folderById[currentId] && !visited.has(currentId)) {
      visited.add(currentId);
      const node = folderById[currentId];
      segments.unshift(node.name);
      currentId = node.parents && node.parents.length > 0 ? node.parents[0] : undefined;
    }

    return segments.join(' / ');
  }, [selectedFolderId, folderById]);

  // 1. Build tree structure from flat folders
  const roots = useMemo(() => {
    const map: Record<string, TreeNode> = {};
    folders.forEach((f) => {
      map[f.id] = { ...f, children: [] };
    });

    const rootNodes: TreeNode[] = [];
    folders.forEach((f) => {
      const node = map[f.id];
      if (!node) return;

      let isChild = false;
      if (f.parents && f.parents.length > 0) {
        const parentId = f.parents[0];
        if (map[parentId]) {
          map[parentId].children.push(node);
          isChild = true;
        }
      }
      if (!isChild) {
        rootNodes.push(node);
      }
    });

    // Sort alphabetically, keeping Drive root pinned first
    const sortNodes = (nodes: TreeNode[]) => {
      nodes.sort((a, b) => {
        const aIsDriveRoot = a.name === 'Drive của tôi (Thư mục gốc)';
        const bIsDriveRoot = b.name === 'Drive của tôi (Thư mục gốc)';
        if (aIsDriveRoot && !bIsDriveRoot) return -1;
        if (!aIsDriveRoot && bIsDriveRoot) return 1;
        return a.name.localeCompare(b.name, 'vi');
      });
      nodes.forEach((n) => {
        if (n.children.length > 0) {
          sortNodes(n.children);
        }
      });
    };
    sortNodes(rootNodes);

    return rootNodes;
  }, [folders]);

  // 2. Perform search and identify matching expansion keys
  const { filteredRoots, autoExpandedKeys } = useMemo(() => {
    const keys = new Set<string>();
    if (!searchTerm.trim()) {
      return { filteredRoots: roots, autoExpandedKeys: keys };
    }

    const term = searchTerm.toLowerCase();

    const process = (node: TreeNode): TreeNode | null => {
      const isMatched = node.name.toLowerCase().includes(term);
      const matchedChildren: TreeNode[] = [];

      node.children.forEach((child) => {
        const processedChild = process(child);
        if (processedChild) {
          matchedChildren.push(processedChild);
        }
      });

      if (isMatched || matchedChildren.length > 0) {
        if (matchedChildren.length > 0) {
          keys.add(node.id);
        }
        return {
          ...node,
          children: matchedChildren,
        };
      }
      return null;
    };

    const results: TreeNode[] = [];
    roots.forEach((root) => {
      const processed = process(root);
      if (processed) {
        results.push(processed);
      }
    });

    return { filteredRoots: results, autoExpandedKeys: keys };
  }, [roots, searchTerm]);

  // Auto-expand Drive root on load so top-level folders are immediately visible
  useEffect(() => {
    const driveRoot = roots.find((r) => r.name === 'Drive của tôi (Thư mục gốc)');
    if (driveRoot) {
      setExpandedFolderIds((prev) => (driveRoot.id in prev ? prev : { ...prev, [driveRoot.id]: true }));
    }
  }, [roots]);

  // If a search occurs, merge auto-expanded keys into visual states
  useEffect(() => {
    if (autoExpandedKeys.size > 0) {
      setExpandedFolderIds((prev) => {
        const updated = { ...prev };
        autoExpandedKeys.forEach((id) => {
          updated[id] = true;
        });
        return updated;
      });
    }
  }, [autoExpandedKeys]);

  const toggleFolder = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedFolderIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const expandAll = () => {
    const updated: Record<string, boolean> = {};
    const traverse = (nodes: TreeNode[]) => {
      nodes.forEach((n) => {
        if (n.children.length > 0) {
          updated[n.id] = true;
          traverse(n.children);
        }
      });
    };
    traverse(roots);
    setExpandedFolderIds(updated);
  };

  const collapseAll = () => {
    setExpandedFolderIds({});
  };

  const renderNode = (node: TreeNode, depth: number = 0) => {
    const hasChildren = node.children.length > 0;
    const isExpanded = !!expandedFolderIds[node.id];
    const isSelected = selectedFolderId === node.id;

    return (
      <div key={node.id} className="relative select-none text-left font-sans">
        {depth > 0 && (
          <div
            className="absolute top-0 bottom-0 w-px bg-slate-200/80"
            style={{ left: `${depth * 18 - 4}px` }}
          />
        )}

        <div
          onClick={() => onSelectFolder(node.id, node.name)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelectFolder(node.id, node.name);
            }
          }}
          className={`flex items-center justify-between min-h-[42px] py-2 pr-3 rounded-xl cursor-pointer text-xs sm:text-[13px] select-none group transition-colors my-0.5 ${
            isSelected
              ? 'bg-[#0F766E] text-white shadow-sm'
              : 'hover:bg-slate-100/80 text-[#172B3A]'
          }`}
          style={{ paddingLeft: `${Math.max(10, depth * 18 + 8)}px` }}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              onClick={(e) => toggleFolder(node.id, e)}
              className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                !hasChildren ? 'opacity-0 pointer-events-none' : ''
              } ${
                isSelected
                  ? 'hover:bg-white/15 text-white'
                  : 'hover:bg-slate-200/70 text-[#64748B]'
              }`}
              type="button"
              aria-label={isExpanded ? `Thu gọn ${node.name}` : `Mở rộng ${node.name}`}
            >
              {isExpanded ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>

            <span className="shrink-0">
              {isSelected ? (
                <FolderOpen className="h-4 w-4 text-white" />
              ) : isExpanded ? (
                <FolderOpen className="h-4 w-4 text-[#0F766E]" />
              ) : (
                <Folder className="h-4 w-4 text-slate-400 group-hover:text-[#0F766E] transition-colors" />
              )}
            </span>

            <span className={`truncate ${isSelected ? 'font-semibold' : 'font-medium'}`} title={node.name}>
              {node.name}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0 pl-2">
            {hasChildren && !isSelected && (
              <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-md bg-slate-100 text-[#64748B] font-medium">
                {node.children.length}
              </span>
            )}

            {isSelected && (
              <span className="w-5 h-5 rounded-md bg-white/20 flex items-center justify-center">
                <Check className="h-3.5 w-3.5 text-white" />
              </span>
            )}
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div className="relative">
            {node.children.map((child) => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-card)] p-3.5 sm:p-4 overflow-hidden flex flex-col gap-3">
      {/* Search and control bar */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
          <input
            type="text"
            placeholder="Tìm thư mục Google Drive..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full min-h-[40px] pl-9 pr-8 py-2 text-xs sm:text-sm border border-slate-200 outline-none rounded-xl bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] text-[#172B3A] font-medium transition-colors"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-[#172B3A] rounded-md cursor-pointer"
              aria-label="Xóa từ khóa tìm thư mục"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={expandAll}
            type="button"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center bg-[#F8FAFC] hover:bg-slate-100 rounded-xl transition-colors border border-slate-200 text-[#64748B] hover:text-[#172B3A] cursor-pointer"
            title="Mở rộng tất cả"
            aria-label="Mở rộng tất cả thư mục"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
          <button
            onClick={collapseAll}
            type="button"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center bg-[#F8FAFC] hover:bg-slate-100 rounded-xl transition-colors border border-slate-200 text-[#64748B] hover:text-[#172B3A] cursor-pointer"
            title="Thu hẹp tất cả"
            aria-label="Thu hẹp tất cả thư mục"
          >
            <Minimize2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Tree container */}
      <div className="max-h-[290px] sm:max-h-[340px] overflow-y-auto pr-1 flex-1 border border-slate-200/80 rounded-xl p-2 bg-[#F8FAFC]/60 scrollbar-thin">
        {folders.length === 0 ? (
          <div className="text-center py-10 px-4">
            <Layers className="h-8 w-8 text-slate-300 mx-auto mb-2" />
            <p className="text-[#64748B] text-xs font-medium">Chưa có danh sách thư mục hoặc đang tải...</p>
          </div>
        ) : filteredRoots.length === 0 ? (
          <div className="text-center py-10 px-4">
            <AlertCircle className="h-8 w-8 text-amber-500 mx-auto mb-2" />
            <p className="text-[#172B3A] text-xs font-semibold">Không tìm thấy thư mục nào phù hợp</p>
            <p className="text-xs text-[#64748B] mt-1">Vui lòng thử từ khóa khác</p>
          </div>
        ) : (
          <div className="space-y-0.5">{filteredRoots.map((root) => renderNode(root, 0))}</div>
        )}
      </div>

      {/* Selected indicator bar */}
      <div className="bg-[#F0FDFA] border border-[#CCFBF1] rounded-xl p-3 flex items-center justify-between gap-3 text-left">
        <div className="min-w-0 flex-1">
          <span className="text-[11px] font-semibold text-[#0F766E] block">Thư mục đang chọn</span>
          <span
            className="text-xs sm:text-[13px] font-bold text-[#172B3A] truncate block mt-0.5"
            title={selectedFolderPath || 'Chưa có thư mục nào được chọn'}
          >
            {selectedFolderPath || 'Chưa có thư mục nào được chọn'}
          </span>
        </div>
        <div className="h-7 w-px bg-[#99F6E4] shrink-0" />
        <div className="shrink-0 flex items-center gap-1.5 font-mono text-xs tabular-nums text-[#0F766E] font-semibold">
          <Layers className="h-3.5 w-3.5 shrink-0" />
          <span>{folders.length} thư mục</span>
        </div>
      </div>
    </div>
  );
}
