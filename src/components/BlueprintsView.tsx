import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import { BlueprintMeta } from '../types';

interface BlueprintsViewProps {
  blueprints: BlueprintMeta[];
  initialSelectedPath: string | null;
}

const CATEGORY_TABS: Array<{ id: 'all' | BlueprintMeta['category']; label: string }> = [
  { id: 'all', label: 'All Files' },
  { id: 'catalog-java', label: 'Java' },
  { id: 'inventory-python', label: 'Python' },
  { id: 'orders-node', label: 'Node.js' },
  { id: 'payments-go', label: 'Go' },
  { id: 'k8s-postgres', label: 'K8s Postgres' },
  { id: 'nginx-docker', label: 'Nginx & Docker' },
  { id: 'terraform-aws', label: 'Terraform' },
  { id: 'kubernetes', label: 'Kubernetes' },
  { id: 'ecs-alb', label: 'ECS & ALB' },
  { id: 'devsecops-cicd', label: 'DevSecOps' },
];

export function BlueprintsView({ blueprints, initialSelectedPath }: BlueprintsViewProps) {
  const [category, setCategory] = useState<'all' | BlueprintMeta['category']>('all');
  const [selectedPath, setSelectedPath] = useState<string>(
    initialSelectedPath ?? blueprints[0]?.path ?? '',
  );
  const [fileContent, setFileContent] = useState<string>('');
  const [fileMeta, setFileMeta] = useState<BlueprintMeta | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (initialSelectedPath) {
      setSelectedPath(initialSelectedPath);
      const match = blueprints.find((b) => b.path === initialSelectedPath);
      if (match) setCategory('all');
    } else if (!selectedPath && blueprints.length > 0) {
      setSelectedPath(blueprints[0].path);
    }
  }, [initialSelectedPath, blueprints, selectedPath]);

  const filteredFiles = useMemo(() => {
    if (category === 'all') return blueprints;
    return blueprints.filter((b) => b.category === category);
  }, [blueprints, category]);

  useEffect(() => {
    if (!selectedPath) return;
    let active = true;
    setLoadingFile(true);
    setLoadError(null);

    fetch(`/api/repo/file?path=${encodeURIComponent(selectedPath)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Unable to load repository file.');
        return (await res.json()) as { meta: BlueprintMeta; content: string };
      })
      .then((data) => {
        if (!active) return;
        setFileMeta(data.meta);
        setFileContent(data.content);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load file.');
      })
      .finally(() => {
        if (active) setLoadingFile(false);
      });

    return () => {
      active = false;
    };
  }, [selectedPath]);

  async function handleCopy() {
    if (!fileContent) return;
    await navigator.clipboard.writeText(fileContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  function handleDownload() {
    if (!fileContent || !selectedPath) return;
    const blob = new Blob([fileContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selectedPath.split('/').pop() ?? 'blueprint.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Polyglot Source &amp; Infrastructure Blueprints</h2>
        <p className="mt-1 text-sm text-slate-600">
          Every file below exists directly in this project repository—ready to build with Docker Compose, provision with Terraform, and deploy on AWS ECS or Kubernetes.
        </p>
      </div>

      {/* Category Filter Strip */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
        {CATEGORY_TABS.map((tab) => {
          const isActive = category === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => {
                setCategory(tab.id);
                const firstInTab =
                  tab.id === 'all'
                    ? blueprints[0]
                    : blueprints.find((b) => b.category === tab.id);
                if (firstInTab) setSelectedPath(firstInTab.path);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Two-Pane Code Explorer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-700">
            Repository Files ({filteredFiles.length})
          </div>
          <div className="divide-y divide-slate-100 max-h-[640px] overflow-y-auto">
            {filteredFiles.map((file) => {
              const isSelected = file.path === selectedPath;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`w-full text-left px-4 py-3 transition-colors ${
                    isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <FileCode2
                      className={`w-4 h-4 shrink-0 ${isSelected ? 'text-blue-700' : 'text-slate-400'}`}
                    />
                    <span
                      className={`font-mono text-xs truncate ${
                        isSelected ? 'font-semibold text-blue-900' : 'font-medium text-slate-900'
                      }`}
                    >
                      {file.path}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 line-clamp-2">{file.summary}</p>
                  <p className="mt-1 text-[11px] font-mono text-slate-400 tabular-nums">
                    {file.language} · {(file.sizeBytes / 1024).toFixed(1)} KB
                  </p>
                </button>
              );
            })}
          </div>
        </aside>

        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="font-mono text-xs font-semibold text-slate-900 truncate">
                {selectedPath || 'Select a file'}
              </div>
              {fileMeta && <div className="text-xs text-slate-500 mt-0.5">{fileMeta.summary}</div>}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                disabled={!fileContent}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Code'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                disabled={!fileContent}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </button>
            </div>
          </div>

          {loadingFile ? (
            <div className="p-8 text-sm text-slate-500">Loading source file...</div>
          ) : loadError ? (
            <div className="p-8 text-sm text-red-700">{loadError}</div>
          ) : (
            <pre className="p-5 bg-slate-950 text-slate-100 text-xs leading-relaxed overflow-x-auto max-h-[600px] overflow-y-auto">
              <code>{fileContent}</code>
            </pre>
          )}
        </section>
      </div>
    </div>
  );
}
