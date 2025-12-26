import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { 
  X, 
  Download, 
  Pause, 
  Play, 
  Folder, 
  Trash2, 
  CheckCircle, 
  XCircle,
  FileText,
  Image,
  Film,
  Music,
  Archive,
  File
} from 'lucide-react';

interface DownloadItem {
  id: string;
  filename: string;
  url: string;
  savePath: string;
  totalBytes: number;
  receivedBytes: number;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted' | 'paused';
  startTime: string;
  speed: number;
  mimeType: string;
}

interface DownloadsPanelProps {
  onClose: () => void;
}

const DownloadsPanel: React.FC<DownloadsPanelProps> = ({ onClose }) => {
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);

  useEffect(() => {
    loadDownloads();
    
    const unsubUpdate = window.lockin.onDownloadUpdated((download: DownloadItem) => {
      setDownloads(prev => {
        const index = prev.findIndex(d => d.id === download.id);
        if (index >= 0) {
          const updated = [...prev];
          updated[index] = download;
          return updated;
        }
        return [download, ...prev];
      });
    });

    const unsubChanged = window.lockin.onDownloadsChanged((newDownloads: DownloadItem[]) => {
      setDownloads(newDownloads);
    });

    return () => {
      unsubUpdate();
      unsubChanged();
    };
  }, []);

  const loadDownloads = async () => {
    const data = await window.lockin.getDownloads();
    setDownloads(data);
  };

  const formatBytes = (bytes: number): string => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const formatSpeed = (bytesPerSecond: number): string => {
    return formatBytes(bytesPerSecond) + '/s';
  };

  const getFileIcon = (mimeType: string) => {
    if (mimeType.startsWith('image/')) return Image;
    if (mimeType.startsWith('video/')) return Film;
    if (mimeType.startsWith('audio/')) return Music;
    if (mimeType.includes('zip') || mimeType.includes('rar') || mimeType.includes('tar')) return Archive;
    if (mimeType.includes('pdf') || mimeType.includes('document')) return FileText;
    return File;
  };

  const getStateColor = (state: string): string => {
    switch (state) {
      case 'completed': return 'text-emerald-400';
      case 'cancelled': return 'text-red-400';
      case 'interrupted': return 'text-amber-400';
      case 'paused': return 'text-amber-400';
      default: return 'text-indigo-400';
    }
  };

  const activeDownloads = downloads.filter(d => d.state === 'progressing' || d.state === 'paused');
  const completedDownloads = downloads.filter(d => d.state !== 'progressing' && d.state !== 'paused');

  return (
    <>
      {/* Backdrop - click to close */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/40 z-[99998]"
        onClick={onClose}
      />
      
      {/* Panel */}
    <motion.div
      initial={{ x: '100%' }}
      animate={{ x: 0 }}
      exit={{ x: '100%' }}
      transition={{ type: 'spring', damping: 25, stiffness: 300 }}
        className="fixed right-0 top-0 bottom-0 w-80 glass-heavy border-l border-white/5 z-[99999] flex flex-col"
    >
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-white/5">
        <div className="flex items-center gap-2">
          <Download className="w-5 h-5 text-indigo-400" />
          <h2 className="font-display font-semibold text-white">Downloads</h2>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-white/5 transition-colors"
        >
          <X className="w-4 h-4 text-white/60" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {downloads.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-white/30">
            <Download className="w-12 h-12 mb-3 opacity-50" />
            <p className="text-sm">No downloads yet</p>
          </div>
        ) : (
          <>
            {/* Active Downloads */}
            {activeDownloads.length > 0 && (
              <div>
                <h3 className="text-xs font-medium text-white/40 uppercase tracking-wider mb-2">
                  In Progress
                </h3>
                {activeDownloads.map((download) => {
                  const FileIcon = getFileIcon(download.mimeType);
                  const progress = download.totalBytes > 0 
                    ? (download.receivedBytes / download.totalBytes) * 100 
                    : 0;

                  return (
                    <motion.div
                      key={download.id}
                      layout
                      className="p-3 rounded-xl bg-white/5 mb-2"
                    >
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-lg bg-indigo-500/20 flex items-center justify-center flex-shrink-0">
                          <FileIcon className="w-5 h-5 text-indigo-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-white truncate">
                            {download.filename}
                          </p>
                          <div className="flex items-center gap-2 text-xs text-white/50 mt-1">
                            <span>{formatBytes(download.receivedBytes)}</span>
                            <span>/</span>
                            <span>{formatBytes(download.totalBytes)}</span>
                            {download.state === 'progressing' && (
                              <>
                                <span>•</span>
                                <span>{formatSpeed(download.speed)}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Progress bar */}
                      <div className="mt-3 h-1.5 bg-white/10 rounded-full overflow-hidden">
                        <motion.div
                          className="h-full bg-indigo-500 rounded-full"
                          initial={{ width: 0 }}
                          animate={{ width: `${progress}%` }}
                        />
                      </div>

                      {/* Actions */}
                      <div className="flex items-center justify-end gap-1 mt-2">
                        {download.state === 'paused' ? (
                          <button
                            onClick={() => window.lockin.resumeDownload(download.id)}
                            className="p-1.5 rounded hover:bg-white/10 transition-colors"
                          >
                            <Play className="w-4 h-4 text-white/60" />
                          </button>
                        ) : (
                          <button
                            onClick={() => window.lockin.pauseDownload(download.id)}
                            className="p-1.5 rounded hover:bg-white/10 transition-colors"
                          >
                            <Pause className="w-4 h-4 text-white/60" />
                          </button>
                        )}
                        <button
                          onClick={() => window.lockin.cancelDownload(download.id)}
                          className="p-1.5 rounded hover:bg-white/10 transition-colors"
                        >
                          <XCircle className="w-4 h-4 text-white/60" />
                        </button>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}

            {/* Completed Downloads */}
            {completedDownloads.length > 0 && (
              <div>
                <h3 className="text-xs font-medium text-white/40 uppercase tracking-wider mb-2">
                  Completed
                </h3>
                {completedDownloads.map((download) => {
                  const FileIcon = getFileIcon(download.mimeType);
                  const StateIcon = download.state === 'completed' ? CheckCircle : XCircle;

                  return (
                    <motion.div
                      key={download.id}
                      layout
                      className="flex items-center gap-3 p-3 rounded-xl hover:bg-white/5 transition-colors mb-2 group"
                    >
                      <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center flex-shrink-0">
                        <FileIcon className="w-5 h-5 text-white/40" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-white/80 truncate">{download.filename}</p>
                        <div className="flex items-center gap-2 text-xs">
                          <StateIcon className={`w-3 h-3 ${getStateColor(download.state)}`} />
                          <span className={getStateColor(download.state)}>
                            {download.state.charAt(0).toUpperCase() + download.state.slice(1)}
                          </span>
                          <span className="text-white/30">•</span>
                          <span className="text-white/30">{formatBytes(download.totalBytes)}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        {download.state === 'completed' && (
                          <>
                            <button
                              onClick={() => window.lockin.openDownload(download.savePath)}
                              className="p-1.5 rounded hover:bg-white/10 transition-colors"
                              title="Open file"
                            >
                              <File className="w-4 h-4 text-white/60" />
                            </button>
                            <button
                              onClick={() => window.lockin.showDownloadInFolder(download.savePath)}
                              className="p-1.5 rounded hover:bg-white/10 transition-colors"
                              title="Show in folder"
                            >
                              <Folder className="w-4 h-4 text-white/60" />
                            </button>
                          </>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </motion.div>
    </>
  );
};

export default DownloadsPanel;

