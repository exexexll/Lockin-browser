import React, { useState, useCallback, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Search,
  Loader2,
  Sparkles,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  BookOpen,
  CheckCircle,
  Globe,
  Brain,
  Filter,
  Paperclip,
  FileText,
  Image,
  Trash2,
} from 'lucide-react';

// Attachment type for file uploads
interface Attachment {
  id: string;
  type: 'image' | 'document';
  name: string;
  size: number;
  file: File;
  preview?: string;
}

interface ResearchResult {
  id: string;
  url: string;
  title: string;
  snippet: string;
  category: string;
  categoryColor: string;
  relevanceScore: number;
  readingTime: number;
  isRead: boolean;
}

interface ResearchConciergePanelProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenTabs: (results: ResearchResult[], groupByCategory: boolean) => void;
  initialQuery?: string;
}

// Progress steps
const PROGRESS_STEPS = [
  { id: 'search', label: 'Searching', icon: Globe },
  { id: 'analyze', label: 'Analyzing', icon: Brain },
  { id: 'categorize', label: 'Categorizing', icon: Filter },
  { id: 'done', label: 'Complete', icon: CheckCircle },
];

export const ResearchConciergePanel: React.FC<ResearchConciergePanelProps> = ({
  isOpen,
  onClose,
  onOpenTabs,
  initialQuery,
}) => {
  const [query, setQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [progress, setProgress] = useState(0);
  const [summary, setSummary] = useState('');
  const [results, setResults] = useState<ResearchResult[]>([]);
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [hasAutoStarted, setHasAutoStarted] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const searchTriggered = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auto-start search when initialQuery is provided
  useEffect(() => {
    if (isOpen && initialQuery && !hasAutoStarted && !searchTriggered.current) {
      setQuery(initialQuery);
      searchTriggered.current = true;
      setHasAutoStarted(true);
      // Trigger search after a short delay to ensure state is set
      setTimeout(() => {
        // Will trigger the search via the form submission
        const searchBtn = document.getElementById('research-search-btn');
        searchBtn?.click();
      }, 100);
    }
  }, [isOpen, initialQuery, hasAutoStarted]);

  // Reset when panel closes
  useEffect(() => {
    if (!isOpen) {
      setHasAutoStarted(false);
      searchTriggered.current = false;
      setAttachments([]);
    }
  }, [isOpen]);

  // Handle file selection
  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    const newAttachments: Attachment[] = [];
    
    Array.from(files).forEach((file, idx) => {
      if (attachments.length + newAttachments.length >= 5) return; // Max 5 files
      
      const isImage = file.type.startsWith('image/');
      const attachment: Attachment = {
        id: `file-${Date.now()}-${idx}`,
        type: isImage ? 'image' : 'document',
        name: file.name,
        size: file.size,
        file,
      };

      // Create preview for images
      if (isImage) {
        const reader = new FileReader();
        reader.onload = (e) => {
          setAttachments(prev => 
            prev.map(a => a.id === attachment.id ? { ...a, preview: e.target?.result as string } : a)
          );
        };
        reader.readAsDataURL(file);
      }

      newAttachments.push(attachment);
    });

    setAttachments(prev => [...prev, ...newAttachments]);
    
    // Reset input
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [attachments.length]);

  // Remove attachment
  const removeAttachment = useCallback((id: string) => {
    setAttachments(prev => prev.filter(a => a.id !== id));
  }, []);

  // Format file size
  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handleSearch = useCallback(async () => {
    if ((!query.trim() && attachments.length === 0) || isSearching) return;

    setIsSearching(true);
    setError(null);
    setResults([]);
    setSummary('');
    setProgress(0);
    setCurrentStep(0);

    // Build search query with attachment info
    let searchQuery = query.trim();
    if (attachments.length > 0) {
      const fileNames = attachments.map(a => a.name).join(', ');
      if (searchQuery) {
        searchQuery = `${searchQuery} (analyzing files: ${fileNames})`;
      } else {
        searchQuery = `Analyze these files: ${fileNames}`;
      }
    }
    
    // Clear attachments after search
    setAttachments([]);

    try {
      // Step 1: Searching
      setCurrentStep(0);
      setProgress(15);
      await new Promise(r => setTimeout(r, 300));
      
      setProgress(30);
      
      // Call the main process to do the research
      const response = await window.lockin.createResearch?.(query.trim());
      
      // Step 2: Analyzing
      setCurrentStep(1);
      setProgress(50);
      await new Promise(r => setTimeout(r, 200));
      
      if (response?.error) {
        throw new Error(response.error);
      }

      // Step 3: Categorizing
      setCurrentStep(2);
      setProgress(75);
      await new Promise(r => setTimeout(r, 200));

      if (response?.results) {
        setResults(response.results);
        setSummary(response.summary || '');
        
        // Expand first category
        if (response.results.length > 0) {
          const firstCategory = response.results[0].category;
          setExpandedCategories(new Set([firstCategory]));
        }
      }

      // Step 4: Done
      setCurrentStep(3);
      setProgress(100);
    } catch (err: any) {
      setError(err.message || 'Research failed. Please try again.');
    } finally {
      setIsSearching(false);
    }
  }, [query, isSearching]);

  const toggleCategory = (category: string) => {
    setExpandedCategories(prev => {
      const next = new Set(prev);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });
  };

  const handleResultClick = (result: ResearchResult) => {
    setResults(prev =>
      prev.map(r => r.id === result.id ? { ...r, isRead: true } : r)
    );
    window.lockin.navigate?.(result.url);
  };

  const handleOpenAll = () => {
    onOpenTabs(results, true);
  };

  // Group results by category
  const groupedResults = results.reduce((acc, result) => {
    if (!acc[result.category]) {
      acc[result.category] = [];
    }
    acc[result.category].push(result);
    return acc;
  }, {} as Record<string, ResearchResult[]>);

  const categoryCount = Object.keys(groupedResults).length;

  if (!isOpen) return null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0, y: 20 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.95, opacity: 0, y: 20 }}
        transition={{ type: 'spring', damping: 25, stiffness: 300 }}
        className="w-full max-w-lg max-h-[85vh] bg-[#0a0a0f] rounded-2xl shadow-2xl border border-white/10 overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between bg-gradient-to-r from-purple-500/10 to-indigo-500/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-purple-500/20">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="font-semibold text-white">AI Research</h2>
              <p className="text-xs text-white/50">Search, analyze & organize</p>
            </div>
          </div>
          <button 
            onClick={onClose} 
            className="p-2 hover:bg-white/10 rounded-lg transition-colors"
          >
            <X className="w-5 h-5 text-white/60" />
          </button>
        </div>

        {/* Search */}
        <div className="p-4 border-b border-white/5">
          {/* Attachment previews */}
          {attachments.length > 0 && (
            <div className="flex gap-2 mb-3 overflow-x-auto pb-2">
              {attachments.map(attachment => (
                <div
                  key={attachment.id}
                  className="relative flex-shrink-0 group"
                >
                  <div className="w-16 h-16 rounded-lg overflow-hidden bg-white/5 border border-white/10">
                    {attachment.type === 'image' && attachment.preview ? (
                      <img
                        src={attachment.preview}
                        alt={attachment.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <FileText className="w-6 h-6 text-purple-400" />
                      </div>
                    )}
                  </div>
                  <button
                    onClick={() => removeAttachment(attachment.id)}
                    className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <X className="w-3 h-3 text-white" />
                  </button>
                  <p className="text-[9px] text-white/40 text-center mt-1 truncate w-16">
                    {attachment.name}
                  </p>
                </div>
              ))}
            </div>
          )}
          
          <div className="flex gap-2">
            {/* Attachment button */}
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isSearching || attachments.length >= 5}
              className="p-3 bg-white/5 border border-white/10 rounded-xl text-white/60 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
              title="Attach files (images, PDFs, docs)"
            >
              <Paperclip className="w-5 h-5" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.pdf,.doc,.docx,.txt"
              multiple
              onChange={handleFileSelect}
              className="hidden"
            />
            
            <div className="flex-1 relative">
              <input
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSearch()}
                placeholder={attachments.length > 0 ? "Add context for these files..." : "What do you want to research?"}
                className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white text-sm placeholder-white/30 focus:outline-none focus:border-purple-500/50 focus:ring-2 focus:ring-purple-500/20 transition-all"
                disabled={isSearching}
              />
              {query && !isSearching && (
                <button
                  onClick={() => setQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 hover:bg-white/10 rounded"
                >
                  <X className="w-3 h-3 text-white/40" />
                </button>
              )}
            </div>
            <button
              id="research-search-btn"
              onClick={handleSearch}
              disabled={(!query.trim() && attachments.length === 0) || isSearching}
              className="px-5 py-3 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl text-white text-sm font-medium transition-all shadow-lg shadow-purple-500/20 disabled:shadow-none"
            >
              {isSearching ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Search className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {/* Progress Steps */}
          {isSearching && (
            <div className="p-5">
              {/* Progress Bar */}
              <div className="mb-4">
                <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                  <motion.div
                    className="h-full bg-gradient-to-r from-purple-500 to-indigo-500 rounded-full"
                    initial={{ width: 0 }}
                    animate={{ width: `${progress}%` }}
                    transition={{ duration: 0.3, ease: 'easeOut' }}
                  />
                </div>
                <p className="text-xs text-white/40 mt-2 text-center">{progress}%</p>
              </div>

              {/* Steps */}
              <div className="flex justify-between">
                {PROGRESS_STEPS.map((step, index) => {
                  const Icon = step.icon;
                  const isActive = index === currentStep;
                  const isComplete = index < currentStep;
                  
                  return (
                    <div key={step.id} className="flex flex-col items-center gap-2">
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center transition-all duration-300 ${
                        isComplete 
                          ? 'bg-green-500/20 text-green-400' 
                          : isActive 
                            ? 'bg-purple-500/20 text-purple-400 ring-2 ring-purple-500/30' 
                            : 'bg-white/5 text-white/30'
                      }`}>
                        {isComplete ? (
                          <CheckCircle className="w-5 h-5" />
                        ) : isActive ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : (
                          <Icon className="w-5 h-5" />
                        )}
                      </div>
                      <span className={`text-xs transition-colors ${
                        isActive ? 'text-purple-400' : isComplete ? 'text-green-400' : 'text-white/30'
                      }`}>
                        {step.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="p-4 m-4 bg-red-500/10 border border-red-500/20 rounded-xl">
              <p className="text-sm text-red-400">{error}</p>
              <button
                onClick={() => setError(null)}
                className="mt-2 text-xs text-red-400/70 hover:text-red-400"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Results */}
          {!isSearching && results.length > 0 && (
            <div className="p-4">
              {/* Summary Card */}
              {summary && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-4 p-4 bg-gradient-to-br from-purple-500/10 to-indigo-500/10 border border-purple-500/20 rounded-xl"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-purple-500/20 flex items-center justify-center flex-shrink-0">
                      <Brain className="w-4 h-4 text-purple-400" />
                    </div>
                    <div>
                      <p className="text-sm text-white/80 leading-relaxed">{summary}</p>
                      <div className="flex items-center gap-4 mt-3 text-xs text-white/40">
                        <span className="flex items-center gap-1">
                          <BookOpen className="w-3.5 h-3.5" />
                          {results.length} results
                        </span>
                        <span className="flex items-center gap-1">
                          <Filter className="w-3.5 h-3.5" />
                          {categoryCount} categories
                        </span>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}

              {/* Grouped Results */}
              <div className="space-y-2">
                {Object.entries(groupedResults).map(([category, items], catIndex) => (
                  <motion.div 
                    key={category}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: catIndex * 0.05 }}
                    className="rounded-xl overflow-hidden border border-white/5"
                  >
                    <button
                      onClick={() => toggleCategory(category)}
                      className="w-full flex items-center gap-3 p-3 bg-white/5 hover:bg-white/8 transition-colors"
                    >
                      <div
                        className="w-3 h-3 rounded-full flex-shrink-0"
                        style={{ backgroundColor: items[0]?.categoryColor || '#6B7280' }}
                      />
                      <span className="text-sm font-medium text-white/90 flex-1 text-left">
                        {category}
                      </span>
                      <span className="text-xs text-white/40 px-2 py-0.5 bg-white/5 rounded-full">
                        {items.length}
                      </span>
                      <motion.div
                        animate={{ rotate: expandedCategories.has(category) ? 180 : 0 }}
                        transition={{ duration: 0.2 }}
                      >
                        <ChevronDown className="w-4 h-4 text-white/40" />
                      </motion.div>
                    </button>

                    <AnimatePresence>
                      {expandedCategories.has(category) && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2 }}
                          className="overflow-hidden"
                        >
                          <div className="p-2 space-y-1 bg-black/20">
                            {items.map((result, index) => (
                              <motion.button
                                key={result.id}
                                initial={{ opacity: 0, x: -10 }}
                                animate={{ opacity: 1, x: 0 }}
                                transition={{ delay: index * 0.03 }}
                                onClick={() => handleResultClick(result)}
                                className={`w-full flex items-start gap-3 p-3 rounded-lg hover:bg-white/5 text-left transition-all group ${
                                  result.isRead ? 'opacity-50' : ''
                                }`}
                              >
                                <div className="mt-0.5 flex-shrink-0">
                                  {result.isRead ? (
                                    <CheckCircle className="w-4 h-4 text-green-500" />
                                  ) : (
                                    <div className="w-4 h-4 rounded-full border-2 border-white/20 group-hover:border-purple-400 transition-colors" />
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm text-white/90 group-hover:text-white transition-colors line-clamp-1">
                                    {result.title}
                                  </p>
                                  <p className="text-xs text-white/40 mt-1 line-clamp-2">
                                    {result.snippet}
                                  </p>
                                  <div className="flex items-center gap-2 mt-2">
                                    <span className="text-[10px] text-white/30 px-1.5 py-0.5 bg-white/5 rounded">
                                      {result.relevanceScore}% match
                                    </span>
                                  </div>
                                </div>
                                <ExternalLink className="w-4 h-4 text-white/20 group-hover:text-purple-400 transition-colors flex-shrink-0 mt-0.5" />
                              </motion.button>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                ))}
              </div>

              {/* Open All Button */}
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.3 }}
                className="mt-4 flex justify-end"
              >
                <button
                  onClick={handleOpenAll}
                  className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 rounded-xl text-sm text-white font-medium transition-all shadow-lg shadow-purple-500/20"
                >
                  <ExternalLink className="w-4 h-4" />
                  Open All ({results.length})
                </button>
              </motion.div>
            </div>
          )}

          {/* Empty State */}
          {!isSearching && !error && results.length === 0 && (
            <div className="p-8 flex flex-col items-center justify-center text-center">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-purple-500/20 to-indigo-500/20 flex items-center justify-center mb-4">
                <Sparkles className="w-8 h-8 text-purple-400" />
              </div>
              <h3 className="text-white font-medium mb-2">AI-Powered Research</h3>
              <p className="text-sm text-white/40 max-w-xs">
                Enter a topic and I'll find, analyze, and categorize relevant sources for you.
              </p>
              <div className="flex flex-wrap justify-center gap-2 mt-4">
                {['Climate change', 'Machine learning', 'Web development'].map(suggestion => (
                  <button
                    key={suggestion}
                    onClick={() => setQuery(suggestion)}
                    className="px-3 py-1.5 text-xs bg-white/5 hover:bg-white/10 border border-white/10 rounded-full text-white/60 hover:text-white/80 transition-all"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};

export default ResearchConciergePanel;
