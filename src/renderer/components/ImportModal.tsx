import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Download,
  Chrome,
  Globe,
  Check,
  AlertCircle,
  Loader2,
  History,
  Bookmark,
  Key,
  FileText,
  ArrowRight,
  Sparkles,
} from 'lucide-react';
import { useTheme } from '../hooks/useTheme';

interface ChromeProfile {
  name: string;
  path: string;
}

interface ImportModalProps {
  onClose: () => void;
}

const ImportModal: React.FC<ImportModalProps> = ({ onClose }) => {
  const { accentColor } = useTheme();
  const [chromeProfiles, setChromeProfiles] = useState<ChromeProfile[]>([]);
  const [step, setStep] = useState<'choose' | 'importing' | 'result'>('choose');
  const [importType, setImportType] = useState<'quick' | 'passwords' | null>(null);
  const [result, setResult] = useState<{
    success: boolean;
    history: number;
    bookmarks: number;
    passwords: number;
    errors: string[];
  } | null>(null);

  useEffect(() => {
    loadChromeProfiles();
  }, []);

  const loadChromeProfiles = async () => {
    try {
      const profiles = await (window as any).lockin.getChromeProfiles?.();
      setChromeProfiles(profiles || []);
    } catch {}
  };

  const handleQuickImport = async () => {
    setImportType('quick');
    setStep('importing');

    try {
      const importResult = await (window as any).lockin.importAllChromeData?.();
      setResult({
        success: importResult?.success ?? false,
        history: importResult?.imported?.history ?? 0,
        bookmarks: importResult?.imported?.bookmarks ?? 0,
        passwords: 0,
        errors: importResult?.errors ?? [],
      });
      setStep('result');
    } catch (error) {
      setResult({
        success: false,
        history: 0,
        bookmarks: 0,
        passwords: 0,
        errors: ['Import failed. Please close Chrome and try again.'],
      });
      setStep('result');
    }
  };

  const handlePasswordImport = async () => {
    setImportType('passwords');
    setStep('importing');

    try {
      const importResult = await (window as any).lockin.importPasswordsCSV?.();
      setResult({
        success: importResult?.success ?? false,
        history: 0,
        bookmarks: 0,
        passwords: importResult?.count ?? 0,
        errors: importResult?.errors ?? [],
      });
      setStep('result');
    } catch (error) {
      setResult({
        success: false,
        history: 0,
        bookmarks: 0,
        passwords: 0,
        errors: ['Password import failed.'],
      });
      setStep('result');
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="w-full max-w-md glass-heavy rounded-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-white/5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 flex items-center justify-center">
              <Download className="w-5 h-5 text-indigo-400" />
            </div>
            <div>
              <h2 className="text-lg font-display font-semibold text-white">
                Import Data
              </h2>
              <p className="text-sm text-white/50">
                Bring your data to Lockin
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-white/5 transition-colors"
          >
            <X className="w-5 h-5 text-white/60" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5">
          <AnimatePresence mode="wait">
            {step === 'choose' && (
              <motion.div
                key="choose"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                className="space-y-4"
              >
                {/* Quick Import - History & Bookmarks */}
                <button
                  onClick={handleQuickImport}
                  className="w-full p-4 rounded-xl bg-gradient-to-r from-indigo-600/80 to-purple-600/80 hover:from-indigo-500 hover:to-purple-500 transition-all text-left group"
                >
                  <div className="flex items-start gap-4">
                    <div className="p-2.5 rounded-xl bg-white/10 group-hover:bg-white/20 transition-colors">
                      <Sparkles className="w-6 h-6 text-white" />
                    </div>
                    <div className="flex-1">
                      <h3 className="font-semibold text-white mb-1 flex items-center gap-2">
                        Quick Import
                        <ArrowRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity" />
                      </h3>
                      <p className="text-sm text-white/70">
                        Import history & bookmarks from Chrome
                      </p>
                      {chromeProfiles.length > 0 && (
                        <p className="text-xs text-white/50 mt-2">
                          Found {chromeProfiles.length} Chrome profile{chromeProfiles.length > 1 ? 's' : ''}
                        </p>
                      )}
                    </div>
                  </div>
                </button>

                {/* Divider */}
                <div className="flex items-center gap-3">
                  <div className="flex-1 h-px bg-white/10" />
                  <span className="text-xs text-white/30">OR</span>
                  <div className="flex-1 h-px bg-white/10" />
                </div>

                {/* Password Import */}
                <button
                  onClick={handlePasswordImport}
                  className="w-full p-4 rounded-xl border border-white/10 hover:border-emerald-500/30 hover:bg-emerald-500/5 transition-all text-left group"
                >
                  <div className="flex items-start gap-4">
                    <div className="p-2.5 rounded-xl bg-emerald-500/10 group-hover:bg-emerald-500/20 transition-colors">
                      <Key className="w-6 h-6 text-emerald-400" />
                    </div>
                    <div className="flex-1">
                      <h3 className="font-medium text-white mb-1 flex items-center gap-2">
                        Import Passwords
                        <ArrowRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity text-emerald-400" />
                      </h3>
                      <p className="text-sm text-white/60 mb-3">
                        Securely import from CSV file
                      </p>
                      <div className="p-3 rounded-lg bg-black/20 text-xs text-white/50 space-y-1">
                        <p>1. Chrome → Settings → Passwords</p>
                        <p>2. Click ⋮ → Export passwords</p>
                        <p>3. Save the CSV file</p>
                      </div>
                    </div>
                  </div>
                </button>
              </motion.div>
            )}

            {step === 'importing' && (
              <motion.div
                key="importing"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="py-12 text-center"
              >
                <div className="w-16 h-16 rounded-full bg-indigo-500/20 flex items-center justify-center mx-auto mb-4">
                  <Loader2 className="w-8 h-8 text-indigo-400 animate-spin" />
                </div>
                <h3 className="text-lg font-display font-semibold text-white mb-2">
                  Importing...
                </h3>
                <p className="text-white/50 text-sm">
                  {importType === 'passwords' 
                    ? 'Reading your password file...'
                    : 'Scanning Chrome profiles...'}
                </p>
              </motion.div>
            )}

            {step === 'result' && result && (
              <motion.div
                key="result"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="py-6 text-center"
              >
                {result.success ? (
                  <>
                    <div className="w-16 h-16 rounded-full bg-emerald-500/20 flex items-center justify-center mx-auto mb-4">
                      <Check className="w-8 h-8 text-emerald-400" />
                    </div>
                    <h3 className="text-lg font-display font-semibold text-white mb-2">
                      Import Complete!
                    </h3>
                    
                    {/* Stats */}
                    <div className="flex justify-center gap-4 my-6">
                      {result.history > 0 && (
                        <div className="px-4 py-3 rounded-xl bg-white/5 text-center">
                          <History className="w-5 h-5 text-indigo-400 mx-auto mb-1" />
                          <p className="text-xl font-bold text-white">{result.history}</p>
                          <p className="text-xs text-white/50">History</p>
                        </div>
                      )}
                      {result.bookmarks > 0 && (
                        <div className="px-4 py-3 rounded-xl bg-white/5 text-center">
                          <Bookmark className="w-5 h-5 text-amber-400 mx-auto mb-1" />
                          <p className="text-xl font-bold text-white">{result.bookmarks}</p>
                          <p className="text-xs text-white/50">Bookmarks</p>
                        </div>
                      )}
                      {result.passwords > 0 && (
                        <div className="px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-center">
                          <Key className="w-5 h-5 text-emerald-400 mx-auto mb-1" />
                          <p className="text-xl font-bold text-emerald-400">{result.passwords}</p>
                          <p className="text-xs text-emerald-400/70">Passwords</p>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="w-16 h-16 rounded-full bg-red-500/20 flex items-center justify-center mx-auto mb-4">
                      <AlertCircle className="w-8 h-8 text-red-400" />
                    </div>
                    <h3 className="text-lg font-display font-semibold text-white mb-2">
                      Import Failed
                    </h3>
                    <p className="text-white/60 text-sm mb-4">
                      {result.errors[0] || 'Something went wrong'}
                    </p>
                    <p className="text-xs text-white/40">
                      Make sure Chrome is completely closed and try again
                    </p>
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 p-5 border-t border-white/5 bg-black/20">
          {step === 'choose' && (
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-white/60 hover:text-white hover:bg-white/5 transition-colors"
            >
              Cancel
            </button>
          )}
          {step === 'result' && (
            <>
              {!result?.success && (
                <button
                  onClick={() => setStep('choose')}
                  className="px-4 py-2 rounded-lg text-white/60 hover:text-white hover:bg-white/5 transition-colors"
                >
                  Try Again
                </button>
              )}
              <button
                onClick={onClose}
                className="px-6 py-2.5 rounded-xl text-white font-medium transition-colors hover:opacity-90"
                style={{ backgroundColor: accentColor }}
              >
                Done
              </button>
            </>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};

export default ImportModal;
