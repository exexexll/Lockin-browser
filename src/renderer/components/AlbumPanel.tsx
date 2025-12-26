import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Plus,
  Search,
  Trash2,
  Check,
  ChevronRight,
  ChevronLeft,
  ArrowLeft,
  BookOpen,
  CheckSquare,
  HelpCircle,
  FileText,
  FolderOpen,
  ExternalLink,
  Copy,
  MoreHorizontal,
  Sparkles,
  Calendar,
  Clock,
  AlertCircle,
} from 'lucide-react';

interface Album {
  id: string;
  name: string;
  description: string;
  type: 'vocab' | 'checklist' | 'questions' | 'notes' | 'custom' | 'calendar';
  icon: string;
  color: string;
  itemCount: number;
  createdAt: string;
}

interface CalendarEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  duration: number; // minutes
  color: string;
  reminder: number; // minutes before event
}

interface AlbumItem {
  id: string;
  albumId: string;
  originalText: string;
  processedContent: string;
  sourceUrl: string;
  sourceTitle: string;
  isCompleted: boolean;
  createdAt: string;
  metadata: Record<string, any>;
}

interface AlbumPanelProps {
  isOpen: boolean;
  onClose: () => void;
  initialSelectedText?: string;
  initialSourceUrl?: string;
  initialSourceTitle?: string;
  targetCalendarAlbumId?: string;
  initialSelectedAlbumId?: string; // Open with this album selected
}

const ALBUM_TYPE_INFO: Record<string, { icon: React.ReactNode; label: string; description: string }> = {
  vocab: { 
    icon: <BookOpen className="w-5 h-5" />, 
    label: 'Vocabulary', 
    description: 'Learn words with definitions, examples & synonyms' 
  },
  checklist: { 
    icon: <CheckSquare className="w-5 h-5" />, 
    label: 'Checklist', 
    description: 'Track tasks and goals with checkable items' 
  },
  questions: { 
    icon: <HelpCircle className="w-5 h-5" />, 
    label: 'Questions', 
    description: 'Practice questions for studying & revision' 
  },
  notes: { 
    icon: <FileText className="w-5 h-5" />, 
    label: 'Notes', 
    description: 'Quick notes with AI summarization' 
  },
  calendar: { 
    icon: <Calendar className="w-5 h-5" />, 
    label: 'Calendar', 
    description: 'Schedule tasks with date, time & duration' 
  },
  custom: { 
    icon: <FolderOpen className="w-5 h-5" />, 
    label: 'Custom', 
    description: 'Create your own collection type' 
  },
};

const AlbumPanel: React.FC<AlbumPanelProps> = ({ isOpen, onClose, initialSelectedText, initialSourceUrl, initialSourceTitle, targetCalendarAlbumId, initialSelectedAlbumId }) => {
  const [albums, setAlbums] = useState<Album[]>([]);
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [albumItems, setAlbumItems] = useState<AlbumItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<AlbumItem[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [pendingText, setPendingText] = useState('');
  const [pendingSourceUrl, setPendingSourceUrl] = useState('');
  const [pendingSourceTitle, setPendingSourceTitle] = useState('');
  const [loading, setLoading] = useState(false);
  
  // Create album form
  const [newAlbumName, setNewAlbumName] = useState('');
  const [newAlbumType, setNewAlbumType] = useState<Album['type']>('notes');
  const [customPrompt, setCustomPrompt] = useState('');
  
  // Calendar state
  const [showCalendarView, setShowCalendarView] = useState(false);
  const [currentCalendarDate, setCurrentCalendarDate] = useState(new Date());
  const [showEventModal, setShowEventModal] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventTime, setEventTime] = useState('09:00');
  const [eventDuration, setEventDuration] = useState(60);
  const [eventReminder, setEventReminder] = useState(30); // minutes before
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [conflictWarning, setConflictWarning] = useState<string | null>(null);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [activeReminders, setActiveReminders] = useState<CalendarEvent[]>([]);
  const [dismissedReminders, setDismissedReminders] = useState<Set<string>>(new Set());
  const [selectedDayView, setSelectedDayView] = useState<string | null>(null); // YYYY-MM-DD for day view
  const [pendingCalendarAlbum, setPendingCalendarAlbum] = useState<Album | null>(null); // For clipboard -> calendar flow
  
  // Calendar helpers
  const getWeekDates = (date: Date) => {
    const start = new Date(date);
    start.setDate(start.getDate() - start.getDay());
    const dates = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      dates.push(d);
    }
    return dates;
  };
  
  const formatDateKey = (date: Date) => {
    return date.toISOString().split('T')[0];
  };
  
  const weekDates = useMemo(() => getWeekDates(currentCalendarDate), [currentCalendarDate]);
  
  const checkConflict = (date: string, time: string, duration: number, excludeId?: string) => {
    const newStart = new Date(`${date}T${time}`);
    const newEnd = new Date(newStart.getTime() + duration * 60000);
    
    for (const event of calendarEvents) {
      if (excludeId && event.id === excludeId) continue;
      if (event.date !== date) continue;
      
      const eventStart = new Date(`${event.date}T${event.startTime}`);
      const eventEnd = new Date(eventStart.getTime() + event.duration * 60000);
      
      if ((newStart >= eventStart && newStart < eventEnd) ||
          (newEnd > eventStart && newEnd <= eventEnd) ||
          (newStart <= eventStart && newEnd >= eventEnd)) {
        return `Conflicts with "${event.title}" (${event.startTime} - ${formatTimeEnd(event.startTime, event.duration)})`;
      }
    }
    return null;
  };
  
  const formatTimeEnd = (startTime: string, duration: number) => {
    const [h, m] = startTime.split(':').map(Number);
    const totalMin = h * 60 + m + duration;
    const endH = Math.floor(totalMin / 60) % 24;
    const endM = totalMin % 60;
    return `${endH.toString().padStart(2, '0')}:${endM.toString().padStart(2, '0')}`;
  };
  
  // Load calendar events from album items
  useEffect(() => {
    if (selectedAlbum?.type === 'calendar') {
      if (albumItems.length > 0) {
        const events: CalendarEvent[] = albumItems.map(item => {
          try {
            const data = JSON.parse(item.processedContent);
            return {
              id: item.id,
              title: data.title || item.originalText,
              date: data.date || formatDateKey(new Date()),
              startTime: data.startTime || '09:00',
              duration: data.duration || 60,
              color: data.color || '#6366f1',
              reminder: data.reminder ?? 30,
            };
          } catch (e) {
            console.error('Failed to parse calendar event:', e, item.processedContent);
            return {
              id: item.id,
              title: item.originalText,
              date: formatDateKey(new Date()),
              startTime: '09:00',
              duration: 60,
              color: '#6366f1',
              reminder: 30,
            };
          }
        });
        setCalendarEvents(events);
      } else {
        setCalendarEvents([]);
      }
    } else {
      setCalendarEvents([]);
    }
  }, [selectedAlbum, albumItems]);
  
  // Check for reminders every minute
  useEffect(() => {
    const checkReminders = () => {
      const now = new Date();
      const upcoming: CalendarEvent[] = [];
      
      calendarEvents.forEach(event => {
        if (dismissedReminders.has(event.id)) return;
        
        const eventDateTime = new Date(`${event.date}T${event.startTime}`);
        const reminderTime = new Date(eventDateTime.getTime() - event.reminder * 60000);
        
        // Show reminder if we're past the reminder time but before the event
        if (now >= reminderTime && now < eventDateTime) {
          upcoming.push(event);
        }
      });
      
      setActiveReminders(upcoming);
    };
    
    checkReminders();
    const interval = setInterval(checkReminders, 30000); // Check every 30 seconds
    
    return () => clearInterval(interval);
  }, [calendarEvents, dismissedReminders]);
  
  const dismissReminder = (eventId: string) => {
    setDismissedReminders(prev => new Set([...prev, eventId]));
    setActiveReminders(prev => prev.filter(e => e.id !== eventId));
  };

  // Reset state when panel closes
  useEffect(() => {
    if (!isOpen) {
      // Reset selection state when panel closes
      setSelectedAlbum(null);
      setAlbumItems([]);
      setShowCalendarView(false);
      setPendingText('');
      setPendingSourceUrl('');
      setPendingSourceTitle('');
      setSearchQuery('');
      setSearchResults([]);
      setShowCreateModal(false);
      setSelectedDayView(null);
    }
  }, [isOpen]);

  // Load albums on mount - and handle initialSelectedAlbumId
  useEffect(() => {
    const loadAndSelect = async () => {
      if (!isOpen) return;
      
      try {
        const result = await window.lockin.getAlbums?.();
        const loadedAlbums = result || [];
        setAlbums(loadedAlbums);
        
        // If we have an initialSelectedAlbumId, select it immediately after loading
        if (initialSelectedAlbumId && loadedAlbums.length > 0) {
          const album = loadedAlbums.find((a: Album) => a.id === initialSelectedAlbumId);
          if (album) {
            setSelectedAlbum(album);
            loadAlbumItems(album.id);
            // For calendar albums, show calendar view
            if (album.type === 'calendar') {
              setShowCalendarView(true);
            }
          }
        }
      } catch (error) {
        console.error('Failed to load albums:', error);
      }
    };
    
    loadAndSelect();
  }, [isOpen, initialSelectedAlbumId]);

  // Handle initial selected text from context menu
  useEffect(() => {
    if (initialSelectedText && isOpen) {
      setPendingText(initialSelectedText);
      setPendingSourceUrl(initialSourceUrl || '');
      setPendingSourceTitle(initialSourceTitle || '');
      if (albums.length === 0) {
        setShowCreateModal(true);
      }
    }
  }, [initialSelectedText, initialSourceUrl, initialSourceTitle, isOpen, albums.length]);
  
  // Handle targetCalendarAlbumId - open event modal when calendar album selected from context menu
  const [calendarModalOpened, setCalendarModalOpened] = useState(false);
  
  useEffect(() => {
    const openCalendarModal = async () => {
      // Skip if modal already opened for this target, or no target
      if (!targetCalendarAlbumId || !isOpen || calendarModalOpened) return;
      
      // Mark as opened to prevent re-triggering
      setCalendarModalOpened(true);
      
      // Load albums if needed
      let albumsList = albums;
      if (albums.length === 0) {
        try {
          const result = await window.lockin.getAlbums?.();
          albumsList = result || [];
          setAlbums(albumsList);
        } catch (error) {
          console.error('Failed to load albums:', error);
          return;
        }
      }
      
      const targetAlbum = albumsList.find(a => a.id === targetCalendarAlbumId);
      
      if (targetAlbum?.type === 'calendar') {
        setPendingCalendarAlbum(targetAlbum);
        setEventTitle(initialSelectedText || '');
        setEventDate(formatDateKey(new Date()));
        setEventTime('09:00');
        setEventDuration(60);
        setEventReminder(30);
        setEditingEventId(null);
        setConflictWarning(null);
        setShowEventModal(true);
      }
    };
    
    openCalendarModal();
  }, [targetCalendarAlbumId, isOpen, initialSelectedText, calendarModalOpened, albums]);
  
  // Reset calendarModalOpened when panel closes or targetCalendarAlbumId changes
  useEffect(() => {
    if (!isOpen || !targetCalendarAlbumId) {
      setCalendarModalOpened(false);
    }
  }, [isOpen, targetCalendarAlbumId]);

  // Listen for album item added notifications and context menu events
  useEffect(() => {
    const handleItemAdded = (data: { albumId: string; albumName: string }) => {
      loadAlbums();
      if (selectedAlbum?.id === data.albumId) {
        loadAlbumItems(data.albumId);
      }
    };

    const handleShowCreate = (data: { selectedText: string }) => {
      setPendingText(data.selectedText);
      setShowCreateModal(true);
    };
    
    const handleShowPicker = async (data: { selectedText: string; sourceUrl: string; sourceTitle: string; targetAlbumId?: string }) => {
      setPendingText(data.selectedText);
      setPendingSourceUrl(data.sourceUrl);
      setPendingSourceTitle(data.sourceTitle);
      
      // If targetAlbumId is provided (calendar album from context menu), open event modal directly
      if (data.targetAlbumId) {
        const targetAlbum = albums.find(a => a.id === data.targetAlbumId);
        if (targetAlbum?.type === 'calendar') {
          setPendingCalendarAlbum(targetAlbum);
          setEventTitle(data.selectedText);
          setEventDate(formatDateKey(new Date()));
          setEventTime('09:00');
          setEventDuration(60);
          setEventReminder(30);
          setEditingEventId(null);
          setConflictWarning(null);
          setShowEventModal(true);
        }
      }
    };

    const unsubItemAdded = window.lockin.onAlbumItemAdded?.(handleItemAdded);
    const unsubShowCreate = window.lockin.onShowCreateAlbum?.(handleShowCreate);
    const unsubShowPicker = window.lockin.onShowAlbumPicker?.(handleShowPicker);
    
    return () => {
      unsubItemAdded?.();
      unsubShowCreate?.();
      unsubShowPicker?.();
    };
  }, [selectedAlbum, albums]);

  const loadAlbums = async () => {
    try {
      const result = await window.lockin.getAlbums?.();
      setAlbums(result || []);
    } catch (error) {
      console.error('Failed to load albums:', error);
    }
  };

  const loadAlbumItems = async (albumId: string) => {
    try {
      setLoading(true);
      const items = await window.lockin.getAlbumItems?.(albumId);
      setAlbumItems(items || []);
    } catch (error) {
      console.error('Failed to load album items:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateAlbum = async () => {
    if (!newAlbumName.trim()) return;
    
    try {
      const album = await window.lockin.createAlbum?.({
        name: newAlbumName,
        type: newAlbumType,
        customPrompt: newAlbumType === 'custom' ? customPrompt : undefined,
      });
      
      // For calendar albums, don't add pending text - events are added manually
      if (album && pendingText && newAlbumType !== 'calendar') {
        await window.lockin.addAlbumItem?.({
          albumId: album.id,
          text: pendingText,
          sourceUrl: pendingSourceUrl,
          sourceTitle: pendingSourceTitle,
        });
        setPendingText('');
        setPendingSourceUrl('');
        setPendingSourceTitle('');
      }
      
      setNewAlbumName('');
      setNewAlbumType('notes');
      setCustomPrompt('');
      setShowCreateModal(false);
      loadAlbums();
      
      if (album) {
        setSelectedAlbum(album);
        loadAlbumItems(album.id);
      }
    } catch (error) {
      console.error('Failed to create album:', error);
    }
  };

  const handleAddToPendingAlbum = async (albumId: string, album?: Album) => {
    if (!pendingText) return;
    
    // For calendar albums, show the event modal to set date/time/duration
    const targetAlbum = album || albums.find(a => a.id === albumId);
    if (targetAlbum?.type === 'calendar') {
      setPendingCalendarAlbum(targetAlbum);
      setEventTitle(pendingText);
      setEventDate(formatDateKey(new Date()));
      setEventTime('09:00');
      setEventDuration(60);
      setEventReminder(30);
      setEditingEventId(null);
      setConflictWarning(null);
      setShowEventModal(true);
      return;
    }
    
    try {
      await window.lockin.addAlbumItem?.({
        albumId,
        text: pendingText,
        sourceUrl: pendingSourceUrl,
        sourceTitle: pendingSourceTitle,
      });
      setPendingText('');
      setPendingSourceUrl('');
      setPendingSourceTitle('');
      loadAlbums();
      if (selectedAlbum?.id === albumId) {
        loadAlbumItems(albumId);
      }
    } catch (error) {
      console.error('Failed to add item:', error);
    }
  };

  const handleToggleItem = async (itemId: string) => {
    try {
      await window.lockin.toggleAlbumItem?.(itemId);
      if (selectedAlbum) {
        loadAlbumItems(selectedAlbum.id);
      }
    } catch (error) {
      console.error('Failed to toggle item:', error);
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    try {
      await window.lockin.deleteAlbumItem?.(itemId);
      if (selectedAlbum) {
        loadAlbumItems(selectedAlbum.id);
        loadAlbums();
      }
    } catch (error) {
      console.error('Failed to delete item:', error);
    }
  };

  const handleDeleteAlbum = async (albumId: string) => {
    if (!confirm('Delete this album and all its items?')) return;
    
    try {
      await window.lockin.deleteAlbum?.(albumId);
      setSelectedAlbum(null);
      setAlbumItems([]);
      loadAlbums();
    } catch (error) {
      console.error('Failed to delete album:', error);
    }
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    
    try {
      const results = await window.lockin.searchAlbumItems?.(searchQuery);
      setSearchResults(results || []);
    } catch (error) {
      console.error('Search failed:', error);
    }
  };

  useEffect(() => {
    const debounce = setTimeout(handleSearch, 300);
    return () => clearTimeout(debounce);
  }, [searchQuery]);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
  };
  
  // Calendar event handlers
  const handleAddCalendarEvent = async () => {
    const targetAlbum = pendingCalendarAlbum || selectedAlbum;
    if (!eventTitle.trim() || !eventDate || !targetAlbum) return;
    
    // Only check conflicts if we have events loaded (when in calendar view)
    if (selectedAlbum?.type === 'calendar') {
      const conflict = checkConflict(eventDate, eventTime, eventDuration, editingEventId || undefined);
      if (conflict) {
        setConflictWarning(conflict);
        return;
      }
    }
    
    const eventData = {
      title: eventTitle,
      date: eventDate,
      startTime: eventTime,
      duration: eventDuration,
      reminder: eventReminder,
      color: editingEventId 
        ? calendarEvents.find(e => e.id === editingEventId)?.color || `hsl(${Math.random() * 360}, 70%, 50%)`
        : `hsl(${Math.random() * 360}, 70%, 50%)`,
    };
    
    try {
      if (editingEventId) {
        // Update existing - delete and recreate
        await window.lockin.deleteAlbumItem?.(editingEventId);
      }
      
      // Create item with JSON data in text field for AI to process
      await window.lockin.addAlbumItem?.({
        albumId: targetAlbum.id,
        text: JSON.stringify(eventData),
        sourceUrl: pendingSourceUrl || '',
        sourceTitle: pendingSourceTitle || `Scheduled: ${eventDate} ${eventTime}`,
      });
      
      // Reset form
      setEventTitle('');
      setEventDate('');
      setEventTime('09:00');
      setEventDuration(60);
      setEventReminder(30);
      setShowEventModal(false);
      setConflictWarning(null);
      setEditingEventId(null);
      
      // Clear pending states
      if (pendingCalendarAlbum) {
        setPendingText('');
        setPendingSourceUrl('');
        setPendingSourceTitle('');
        setPendingCalendarAlbum(null);
      }
      
      // Reload items
      if (selectedAlbum?.id === targetAlbum.id) {
        loadAlbumItems(targetAlbum.id);
      }
      loadAlbums();
    } catch (error) {
      console.error('Failed to add calendar event:', error);
    }
  };
  
  const handleEditEvent = (event: CalendarEvent) => {
    setEditingEventId(event.id);
    setEventTitle(event.title);
    setEventDate(event.date);
    setEventTime(event.startTime);
    setEventDuration(event.duration);
    setEventReminder(event.reminder || 30);
    setConflictWarning(null);
    setShowEventModal(true);
  };
  
  const openEventModalForDate = (date: Date, time?: string) => {
    setEventDate(formatDateKey(date));
    setEventTitle('');
    setEventTime(time || '09:00');
    setEventDuration(60);
    setEventReminder(30);
    setEditingEventId(null);
    setConflictWarning(null);
    setShowEventModal(true);
  };
  
  const openDayView = (date: Date) => {
    setSelectedDayView(formatDateKey(date));
  };
  
  const closeDayView = () => {
    setSelectedDayView(null);
  };
  
  const getDayEvents = (dateKey: string) => {
    return calendarEvents.filter(e => e.date === dateKey).sort((a, b) => a.startTime.localeCompare(b.startTime));
  };

  // Parse markdown-style formatting to JSX
  const parseMarkdownText = (text: string) => {
    if (!text) return null;
    
    // Split into lines and process each
    const lines = text.split('\n').filter(l => l.trim());
    
    return lines.map((line, i) => {
      // Process bold **text**
      let processed = line.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      // Process italic _text_ or *text*
      processed = processed.replace(/_([^_]+)_/g, '<em>$1</em>');
      processed = processed.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>');
      
      return (
        <p 
          key={i} 
          className="text-sm text-white/80 leading-relaxed"
          dangerouslySetInnerHTML={{ __html: processed }}
        />
      );
    });
  };

  const renderProcessedContent = (item: AlbumItem, album: Album) => {
    try {
      const data = JSON.parse(item.processedContent);
      
      switch (album.type) {
        case 'vocab':
          return (
            <div className="space-y-2">
              <div className="flex items-baseline gap-2">
                <span className="text-lg font-semibold text-white">{data.word || item.originalText}</span>
                {data.partOfSpeech && (
                  <span className="text-xs text-white/40 italic">({data.partOfSpeech})</span>
                )}
              </div>
              {data.definition && (
                <p className="text-sm text-white/70">{data.definition}</p>
              )}
              {data.example && (
                <p className="text-sm text-white/50 italic">&quot;{data.example}&quot;</p>
              )}
              {data.synonyms?.length > 0 && (
                <div className="flex gap-1 flex-wrap mt-2">
                  <span className="text-xs text-white/40">Synonyms:</span>
                  {data.synonyms.map((s: string, i: number) => (
                    <span key={i} className="px-2 py-0.5 text-xs bg-indigo-500/20 text-indigo-300 rounded">
                      {s}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
          
        case 'checklist':
          if (data.items) {
            return (
              <div className="space-y-1">
                {data.items.map((listItem: any, i: number) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${
                      listItem.priority === 'high' ? 'bg-red-400' :
                      listItem.priority === 'medium' ? 'bg-amber-400' : 'bg-emerald-400'
                    }`} />
                    <span className="text-sm text-white/80">{listItem.text}</span>
                  </div>
                ))}
              </div>
            );
          }
          return <p className="text-sm text-white/70">{item.originalText}</p>;
          
        case 'questions':
          if (data.questions) {
            return (
              <div className="space-y-3">
                {data.questions.map((q: any, i: number) => (
                  <div key={i} className="p-3 bg-white/5 rounded-lg">
                    <div className="flex items-start gap-2 mb-2">
                      <span className="text-xs px-1.5 py-0.5 bg-amber-500/20 text-amber-300 rounded">
                        {q.difficulty || 'Q'}
                      </span>
                      <p className="text-sm text-white/90 flex-1">{q.question}</p>
                    </div>
                    <details className="group">
                      <summary className="text-xs text-indigo-400 cursor-pointer hover:text-indigo-300">
                        Show Answer
                      </summary>
                      <p className="mt-2 text-sm text-emerald-400/90 pl-2 border-l-2 border-emerald-500/30">
                        {q.answer}
                      </p>
                    </details>
                  </div>
                ))}
              </div>
            );
          }
          return <p className="text-sm text-white/70">{item.originalText}</p>;
          
        case 'notes':
          return (
            <div className="space-y-2">
              {data.summary && (
                <p className="text-sm text-white/80">{data.summary}</p>
              )}
              {data.keyPoints?.length > 0 && (
                <ul className="space-y-1">
                  {data.keyPoints.map((point: string, i: number) => (
                    <li key={i} className="text-sm text-white/60 flex items-start gap-2">
                      <span className="text-emerald-400 mt-1">•</span>
                      {point}
                    </li>
                  ))}
                </ul>
              )}
              {data.tags?.length > 0 && (
                <div className="flex gap-1 flex-wrap">
                  {data.tags.map((tag: string, i: number) => (
                    <span key={i} className="px-2 py-0.5 text-xs bg-purple-500/20 text-purple-300 rounded">
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
          
        default:
          return <p className="text-sm text-white/70 whitespace-pre-wrap">{item.processedContent}</p>;
      }
    } catch {
      // If not valid JSON, parse markdown formatting
      const content = item.processedContent || item.originalText;
      return <div className="space-y-1">{parseMarkdownText(content)}</div>;
    }
  };

  if (!isOpen) return null;

  // If opened just for calendar event, only show the event modal
  const isCalendarOnlyMode = !!targetCalendarAlbumId && showEventModal;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          if (isCalendarOnlyMode) {
            setShowEventModal(false);
            setPendingCalendarAlbum(null);
            setPendingText('');
            setPendingSourceUrl('');
            setPendingSourceTitle('');
          }
          onClose();
        }
      }}
    >
      {/* Only show main panel if not in calendar-only mode */}
      {!isCalendarOnlyMode && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          className="w-full max-w-4xl h-[80vh] rounded-2xl overflow-hidden flex flex-col"
          style={{
            background: 'linear-gradient(135deg, rgba(26, 26, 46, 0.98) 0%, rgba(16, 16, 32, 0.98) 100%)',
            border: '1px solid rgba(99, 102, 241, 0.2)',
            boxShadow: '0 25px 100px -20px rgba(99, 102, 241, 0.3)',
          }}
        >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            {selectedAlbum && (
              <button
                onClick={() => { setSelectedAlbum(null); setAlbumItems([]); }}
                className="p-2 hover:bg-white/10 rounded-lg transition-colors"
              >
                <ArrowLeft className="w-5 h-5 text-white/60" />
              </button>
            )}
            <h2 className="text-xl font-semibold text-white">
              {selectedAlbum ? (
                <span className="flex items-center gap-3">
                  <span 
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold text-white"
                    style={{ backgroundColor: selectedAlbum.color }}
                  >
                    {selectedAlbum.icon}
                  </span>
                  {selectedAlbum.name}
                </span>
              ) : (
                'Albums'
              )}
            </h2>
            {selectedAlbum && (
              <span className="text-sm text-white/40">
                {albumItems.length} items
              </span>
            )}
          </div>
          
          <div className="flex items-center gap-2">
            {!selectedAlbum && (
              <button
                onClick={() => setShowCreateModal(true)}
                className="flex items-center gap-2 px-4 py-2 bg-indigo-500 hover:bg-indigo-600 text-white rounded-lg transition-colors"
              >
                <Plus className="w-4 h-4" />
                New Album
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 hover:bg-white/10 rounded-lg transition-colors"
            >
              <X className="w-5 h-5 text-white/60" />
            </button>
          </div>
        </div>

        {/* Pending text banner */}
        {pendingText && !selectedAlbum && (
          <div className="px-4 py-3 bg-indigo-500/20 border-b border-indigo-500/30">
            <div className="flex items-center gap-3">
              <Sparkles className="w-5 h-5 text-indigo-400" />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-indigo-300">Adding to album:</p>
                <p className="text-white truncate">"{pendingText}"</p>
              </div>
              <button
                onClick={() => {
                  setPendingText('');
                  setPendingSourceUrl('');
                  setPendingSourceTitle('');
                }}
                className="text-xs text-white/50 hover:text-white"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Search bar */}
        {!selectedAlbum && (
          <div className="p-4 border-b border-white/5">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search all albums..."
                className="w-full pl-10 pr-4 py-2.5 bg-white/5 border border-white/10 rounded-xl text-white placeholder-white/30 focus:outline-none focus:border-indigo-500/50"
              />
            </div>
          </div>
        )}

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4">
          {selectedAlbum?.type === 'calendar' ? (
            // Calendar View
            <div className="h-full flex flex-col">
              {/* Calendar Header */}
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      const prev = new Date(currentCalendarDate);
                      prev.setDate(prev.getDate() - 7);
                      setCurrentCalendarDate(prev);
                    }}
                    className="p-1.5 hover:bg-white/10 rounded-lg"
                  >
                    <ChevronLeft className="w-5 h-5 text-white/70" />
                  </button>
                  <button
                    onClick={() => setCurrentCalendarDate(new Date())}
                    className="px-3 py-1 text-sm bg-white/10 hover:bg-white/20 rounded-lg text-white"
                  >
                    Today
                  </button>
                  <button
                    onClick={() => {
                      const next = new Date(currentCalendarDate);
                      next.setDate(next.getDate() + 7);
                      setCurrentCalendarDate(next);
                    }}
                    className="p-1.5 hover:bg-white/10 rounded-lg"
                  >
                    <ChevronRight className="w-5 h-5 text-white/70" />
                  </button>
                </div>
                <h3 className="text-lg font-semibold text-white">
                  {currentCalendarDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                </h3>
                <button
                  onClick={() => openEventModalForDate(new Date())}
                  className="flex items-center gap-2 px-3 py-1.5 bg-indigo-500 hover:bg-indigo-600 rounded-lg text-white text-sm"
                >
                  <Plus className="w-4 h-4" />
                  Add Event
                </button>
              </div>
              
              {/* Week Header */}
              <div className="grid grid-cols-7 gap-1 mb-2">
                {['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].map(day => (
                  <div key={day} className="text-center text-xs text-white/50 py-2">
                    {day}
                  </div>
                ))}
              </div>
              
              {/* Week Dates */}
              <div className="grid grid-cols-7 gap-1 mb-4">
                {weekDates.map(date => {
                  const isToday = formatDateKey(date) === formatDateKey(new Date());
                  const dateKey = formatDateKey(date);
                  const dayEventCount = calendarEvents.filter(e => e.date === dateKey).length;
                  return (
                    <button
                      key={dateKey}
                      onClick={() => openDayView(date)}
                      className={`text-center py-2 rounded-lg transition-colors relative ${
                        isToday 
                          ? 'bg-indigo-500 text-white' 
                          : selectedDayView === dateKey
                            ? 'bg-white/20 text-white'
                            : 'hover:bg-white/10 text-white/70'
                      }`}
                    >
                      <span>{date.getDate()}</span>
                      {dayEventCount > 0 && (
                        <span className="absolute -top-1 -right-1 w-5 h-5 bg-amber-500 text-white text-xs rounded-full flex items-center justify-center">
                          {dayEventCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              
              {/* Day View Panel */}
              <AnimatePresence>
                {selectedDayView && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="mb-4 bg-white/5 rounded-xl border border-white/10 overflow-hidden"
                  >
                    <div className="p-4">
                      <div className="flex items-center justify-between mb-4">
                        <div>
                          <h4 className="text-lg font-semibold text-white">
                            {new Date(selectedDayView + 'T00:00:00').toLocaleDateString('en-US', { 
                              weekday: 'long', 
                              month: 'long', 
                              day: 'numeric' 
                            })}
                          </h4>
                          <p className="text-sm text-white/50">
                            {getDayEvents(selectedDayView).length} event{getDayEvents(selectedDayView).length !== 1 ? 's' : ''} scheduled
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => openEventModalForDate(new Date(selectedDayView + 'T00:00:00'))}
                            className="flex items-center gap-1 px-3 py-1.5 bg-indigo-500 hover:bg-indigo-600 rounded-lg text-white text-sm"
                          >
                            <Plus className="w-4 h-4" />
                            Add
                          </button>
                          <button
                            onClick={closeDayView}
                            className="p-1.5 hover:bg-white/10 rounded-lg"
                          >
                            <X className="w-5 h-5 text-white/60" />
                          </button>
                        </div>
                      </div>
                      
                      {getDayEvents(selectedDayView).length === 0 ? (
                        <div className="text-center py-8 text-white/40">
                          <Calendar className="w-12 h-12 mx-auto mb-2 opacity-50" />
                          <p>No events scheduled for this day</p>
                          <button
                            onClick={() => openEventModalForDate(new Date(selectedDayView + 'T00:00:00'))}
                            className="mt-3 text-indigo-400 hover:text-indigo-300 text-sm"
                          >
                            + Add your first event
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2 max-h-[300px] overflow-y-auto">
                          {getDayEvents(selectedDayView).map(event => (
                            <div 
                              key={event.id}
                              onClick={() => handleEditEvent(event)}
                              className="flex items-center gap-3 p-3 rounded-lg hover:bg-white/10 cursor-pointer transition-colors group"
                              style={{ borderLeft: `3px solid ${event.color}` }}
                            >
                              <div className="flex-1 min-w-0">
                                <p className="font-medium text-white truncate">{event.title}</p>
                                <p className="text-sm text-white/50">
                                  {event.startTime} - {formatTimeEnd(event.startTime, event.duration)}
                                  <span className="ml-2 text-white/30">({event.duration} min)</span>
                                </p>
                                {event.reminder > 0 && (
                                  <p className="text-xs text-amber-400/70 mt-1">
                                    <Clock className="w-3 h-3 inline mr-1" />
                                    Reminder {event.reminder < 60 ? `${event.reminder} min` : `${event.reminder / 60} hr`} before
                                  </p>
                                )}
                              </div>
                              <ChevronRight className="w-5 h-5 text-white/30 group-hover:text-white/60" />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
              
              {/* Time Grid */}
              <div className="flex-1 overflow-y-auto border border-white/10 rounded-xl">
                <div className="relative min-h-[600px]">
                  {/* Time labels */}
                  <div className="absolute left-0 top-0 w-16 h-full border-r border-white/10">
                    {Array.from({ length: 24 }, (_, i) => (
                      <div key={i} className="h-[50px] text-xs text-white/40 text-right pr-2 pt-1">
                        {i === 0 ? '12 AM' : i < 12 ? `${i} AM` : i === 12 ? '12 PM' : `${i - 12} PM`}
                      </div>
                    ))}
                  </div>
                  
                  {/* Day columns */}
                  <div className="ml-16 grid grid-cols-7 h-full">
                    {weekDates.map(date => {
                      const dateKey = formatDateKey(date);
                      const dayEvents = calendarEvents.filter(e => e.date === dateKey);
                      
                      return (
                        <div 
                          key={dateKey} 
                          className="relative border-r border-white/5 min-h-[1200px]"
                          onClick={(e) => {
                            if (e.target === e.currentTarget) {
                              // Calculate time from click position
                              const rect = e.currentTarget.getBoundingClientRect();
                              const y = e.clientY - rect.top;
                              const hour = Math.floor(y / 50);
                              const mins = Math.round(((y % 50) / 50) * 60 / 15) * 15; // Round to 15 min
                              const time = `${hour.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`;
                              openEventModalForDate(date, time);
                            }
                          }}
                        >
                          {/* Hour lines */}
                          {Array.from({ length: 24 }, (_, i) => (
                            <div key={i} className="h-[50px] border-b border-white/5" />
                          ))}
                          
                          {/* Events */}
                          {dayEvents.map(event => {
                            const [h, m] = event.startTime.split(':').map(Number);
                            const top = (h * 60 + m) * (50 / 60);
                            const height = event.duration * (50 / 60);
                            
                            return (
                              <div
                                key={event.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleEditEvent(event);
                                }}
                                className="absolute left-1 right-1 rounded-md px-2 py-1 cursor-pointer hover:opacity-90 overflow-hidden"
                                style={{
                                  top: `${top}px`,
                                  height: `${Math.max(height, 20)}px`,
                                  backgroundColor: event.color,
                                }}
                              >
                                <p className="text-xs font-medium text-white truncate">{event.title}</p>
                                <p className="text-[10px] text-white/70">
                                  {event.startTime} - {formatTimeEnd(event.startTime, event.duration)}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          ) : selectedAlbum ? (
            // Album items view
            <div className="space-y-3">
              {loading ? (
                <div className="flex items-center justify-center py-12">
                  <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                </div>
              ) : albumItems.length === 0 ? (
                <div className="text-center py-12">
                  <div 
                    className="w-16 h-16 rounded-2xl flex items-center justify-center text-2xl font-bold text-white mx-auto mb-4"
                    style={{ backgroundColor: selectedAlbum.color }}
                  >
                    {selectedAlbum.icon}
                  </div>
                  <p className="text-white/40">No items yet</p>
                  <p className="text-white/30 text-sm mt-1">Highlight text on any page and right-click to add</p>
                </div>
              ) : (
                albumItems.map((item) => (
                  <motion.div
                    key={item.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-4 bg-white/5 hover:bg-white/10 rounded-xl border border-white/5 group transition-colors"
                  >
                    <div className="flex items-start gap-3">
                      {selectedAlbum.type === 'checklist' && (
                        <button
                          onClick={() => handleToggleItem(item.id)}
                          className={`mt-1 w-5 h-5 rounded border-2 flex items-center justify-center transition-colors ${
                            item.isCompleted 
                              ? 'bg-emerald-500 border-emerald-500' 
                              : 'border-white/30 hover:border-emerald-500'
                          }`}
                        >
                          {item.isCompleted && <Check className="w-3 h-3 text-white" />}
                        </button>
                      )}
                      
                      <div className={`flex-1 min-w-0 ${item.isCompleted ? 'opacity-50' : ''}`}>
                        {renderProcessedContent(item, selectedAlbum)}
                        
                        {item.sourceTitle && (
                          <div className="mt-2 flex items-center gap-2 text-xs text-white/30">
                            <ExternalLink className="w-3 h-3" />
                            <span className="truncate">{item.sourceTitle}</span>
                          </div>
                        )}
                      </div>
                      
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => copyToClipboard(item.originalText)}
                          className="p-1.5 hover:bg-white/10 rounded"
                          title="Copy original"
                        >
                          <Copy className="w-4 h-4 text-white/50" />
                        </button>
                        <button
                          onClick={() => handleDeleteItem(item.id)}
                          className="p-1.5 hover:bg-red-500/20 rounded"
                          title="Delete"
                        >
                          <Trash2 className="w-4 h-4 text-red-400" />
                        </button>
                      </div>
                    </div>
                  </motion.div>
                ))
              )}
            </div>
          ) : searchQuery && searchResults.length > 0 ? (
            // Search results
            <div className="space-y-3">
              <p className="text-sm text-white/40 mb-4">{searchResults.length} results found</p>
              {searchResults.map((item) => (
                <div
                  key={item.id}
                  className="p-4 bg-white/5 hover:bg-white/10 rounded-xl border border-white/5"
                >
                  <div className="flex items-center gap-2 mb-2">
                    <span>{item.metadata?.albumIcon}</span>
                    <span className="text-sm text-white/50">{item.metadata?.albumName}</span>
                  </div>
                  <p className="text-white/80">{item.originalText}</p>
                </div>
              ))}
            </div>
          ) : (
            // Albums list
            <div className="grid grid-cols-2 gap-4">
              {albums.map((album) => (
                <motion.div
                  key={album.id}
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    if (pendingText) {
                      handleAddToPendingAlbum(album.id);
                    } else {
                      setSelectedAlbum(album);
                      loadAlbumItems(album.id);
                    }
                  }}
                  className="p-4 rounded-xl cursor-pointer transition-all border border-white/10 hover:border-white/20"
                  style={{ backgroundColor: `${album.color}20` }}
                >
                  <div className="flex items-start justify-between mb-3">
                    <div 
                      className="w-12 h-12 rounded-xl flex items-center justify-center text-lg font-bold text-white"
                      style={{ backgroundColor: album.color }}
                    >
                      {album.icon}
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteAlbum(album.id);
                      }}
                      className="p-1.5 hover:bg-white/10 rounded opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <Trash2 className="w-4 h-4 text-red-400" />
                    </button>
                  </div>
                  <h3 className="font-semibold text-white mb-1">{album.name}</h3>
                  <p className="text-sm text-white/50 mb-2">{album.description}</p>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-white/30">{album.itemCount} items</span>
                    <ChevronRight className="w-4 h-4 text-white/30" />
                  </div>
                </motion.div>
              ))}
              
              {albums.length === 0 && !searchQuery && (
                <div className="col-span-2 text-center py-12">
                  <div className="text-6xl mb-4">📚</div>
                  <p className="text-white/60 mb-2">No albums yet</p>
                  <p className="text-white/40 text-sm">Create your first album to start collecting</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Delete album button when viewing album */}
        {selectedAlbum && (
          <div className="p-4 border-t border-white/10">
            <button
              onClick={() => handleDeleteAlbum(selectedAlbum.id)}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              Delete Album
            </button>
          </div>
        )}
      </motion.div>
      )}

      {/* Create Album Modal */}
      <AnimatePresence>
        {showCreateModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50"
            onClick={(e) => e.target === e.currentTarget && setShowCreateModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="w-full max-w-lg p-6 rounded-2xl"
              style={{
                background: 'linear-gradient(135deg, rgba(30, 30, 50, 0.98) 0%, rgba(20, 20, 40, 0.98) 100%)',
                border: '1px solid rgba(99, 102, 241, 0.3)',
              }}
            >
              <h3 className="text-xl font-semibold text-white mb-6">Create New Album</h3>
              
              <div className="space-y-4">
                <div>
                  <label className="block text-sm text-white/60 mb-2">Album Name</label>
                  <input
                    type="text"
                    value={newAlbumName}
                    onChange={(e) => setNewAlbumName(e.target.value)}
                    placeholder="My Vocabulary"
                    className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder-white/30 focus:outline-none focus:border-indigo-500/50"
                    autoFocus
                  />
                </div>
                
                <div>
                  <label className="block text-sm text-white/60 mb-2">Album Type</label>
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(ALBUM_TYPE_INFO).map(([type, info]) => (
                      <button
                        key={type}
                        onClick={() => setNewAlbumType(type as Album['type'])}
                        className={`flex items-center gap-3 p-3 rounded-xl border transition-all ${
                          newAlbumType === type
                            ? 'bg-indigo-500/20 border-indigo-500/50 text-white'
                            : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10'
                        }`}
                      >
                        {info.icon}
                        <div className="text-left">
                          <p className="text-sm font-medium">{info.label}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-white/40">
                    {ALBUM_TYPE_INFO[newAlbumType].description}
                  </p>
                </div>
                
                {newAlbumType === 'custom' && (
                  <div>
                    <label className="block text-sm text-white/60 mb-2">Custom AI Prompt (optional)</label>
                    <textarea
                      value={customPrompt}
                      onChange={(e) => setCustomPrompt(e.target.value)}
                      placeholder="Describe how AI should process your items..."
                      rows={3}
                      className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder-white/30 focus:outline-none focus:border-indigo-500/50 resize-none"
                    />
                  </div>
                )}
                
                {pendingText && (
                  <div className="p-3 bg-indigo-500/10 rounded-xl border border-indigo-500/20">
                    <p className="text-xs text-indigo-300 mb-1">Will add selected text:</p>
                    <p className="text-sm text-white truncate">"{pendingText}"</p>
                  </div>
                )}
              </div>
              
              <div className="flex gap-3 mt-6">
                <button
                  onClick={() => setShowCreateModal(false)}
                  className="flex-1 px-4 py-3 bg-white/5 hover:bg-white/10 text-white rounded-xl transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleCreateAlbum}
                  disabled={!newAlbumName.trim()}
                  className="flex-1 px-4 py-3 bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl transition-colors"
                >
                  Create Album
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      
      {/* Reminder Sidebar */}
      <AnimatePresence>
        {activeReminders.length > 0 && (
          <motion.div
            initial={{ x: 300, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 300, opacity: 0 }}
            className="fixed right-4 top-1/2 -translate-y-1/2 z-[9999] w-80"
          >
            <div 
              className="rounded-2xl overflow-hidden shadow-2xl"
              style={{
                background: 'linear-gradient(135deg, rgba(251, 191, 36, 0.95) 0%, rgba(245, 158, 11, 0.95) 100%)',
                border: '1px solid rgba(255, 255, 255, 0.3)',
              }}
            >
              <div className="p-4 border-b border-white/20">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 bg-white/20 rounded-full flex items-center justify-center">
                    <Clock className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h4 className="text-white font-semibold">Upcoming Events</h4>
                    <p className="text-white/70 text-xs">{activeReminders.length} reminder{activeReminders.length > 1 ? 's' : ''}</p>
                  </div>
                </div>
              </div>
              
              <div className="max-h-[400px] overflow-y-auto">
                {activeReminders.map(event => {
                  const eventTime = new Date(`${event.date}T${event.startTime}`);
                  const now = new Date();
                  const minsUntil = Math.round((eventTime.getTime() - now.getTime()) / 60000);
                  
                  return (
                    <div 
                      key={event.id}
                      className="p-4 border-b border-white/10 hover:bg-white/10 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <div 
                            className="w-2 h-2 rounded-full inline-block mr-2"
                            style={{ backgroundColor: event.color }}
                          />
                          <span className="font-medium text-white">{event.title}</span>
                          <p className="text-white/80 text-sm mt-1">
                            {event.startTime} - {formatTimeEnd(event.startTime, event.duration)}
                          </p>
                          <p className="text-white/60 text-xs mt-1">
                            {minsUntil <= 0 ? 'Starting now!' : 
                             minsUntil < 60 ? `Starts in ${minsUntil} min` :
                             `Starts in ${Math.round(minsUntil / 60)} hr`}
                          </p>
                        </div>
                        <button
                          onClick={() => dismissReminder(event.id)}
                          className="p-1.5 hover:bg-white/20 rounded-lg transition-colors"
                          title="Dismiss"
                        >
                          <X className="w-4 h-4 text-white/70" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
              
              <div className="p-3 bg-black/10">
                <button
                  onClick={() => {
                    activeReminders.forEach(e => dismissReminder(e.id));
                  }}
                  className="w-full py-2 text-sm text-white/80 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
                >
                  Dismiss All
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      
      {/* Calendar Event Modal */}
      <AnimatePresence>
        {showEventModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[10001] flex items-center justify-center p-4 bg-black/50"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setShowEventModal(false);
                setPendingCalendarAlbum(null);
                // If opened via context menu for calendar, close entire panel
                if (targetCalendarAlbumId) {
                  setPendingText('');
                  setPendingSourceUrl('');
                  setPendingSourceTitle('');
                  onClose();
                }
              }
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="w-full max-w-md p-6 rounded-2xl"
              style={{
                background: 'linear-gradient(135deg, rgba(30, 30, 50, 0.98) 0%, rgba(20, 20, 40, 0.98) 100%)',
                border: '1px solid rgba(99, 102, 241, 0.3)',
              }}
            >
              <h3 className="text-xl font-semibold text-white mb-6">
                {editingEventId ? 'Edit Event' : 'Schedule Event'}
              </h3>
              
              <div className="space-y-4">
                <div>
                  <label className="block text-sm text-white/60 mb-2">Event Title</label>
                  <input
                    type="text"
                    value={eventTitle}
                    onChange={(e) => setEventTitle(e.target.value)}
                    placeholder="e.g., Study Session, Meeting..."
                    className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder-white/30 focus:outline-none focus:border-indigo-500/50"
                    autoFocus
                  />
                </div>
                
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm text-white/60 mb-2">
                      <Calendar className="w-4 h-4 inline mr-1" />
                      Date
                    </label>
                    <input
                      type="date"
                      value={eventDate}
                      onChange={(e) => {
                        setEventDate(e.target.value);
                        setConflictWarning(checkConflict(e.target.value, eventTime, eventDuration, editingEventId || undefined));
                      }}
                      className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white focus:outline-none focus:border-indigo-500/50"
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm text-white/60 mb-2">
                      <Clock className="w-4 h-4 inline mr-1" />
                      Time
                    </label>
                    <input
                      type="time"
                      value={eventTime}
                      onChange={(e) => {
                        setEventTime(e.target.value);
                        setConflictWarning(checkConflict(eventDate, e.target.value, eventDuration, editingEventId || undefined));
                      }}
                      className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white focus:outline-none focus:border-indigo-500/50"
                    />
                  </div>
                </div>
                
                <div>
                  <label className="block text-sm text-white/60 mb-2">Duration</label>
                  <div className="flex gap-2">
                    {[30, 60, 90, 120].map(dur => (
                      <button
                        key={dur}
                        onClick={() => {
                          setEventDuration(dur);
                          setConflictWarning(checkConflict(eventDate, eventTime, dur, editingEventId || undefined));
                        }}
                        className={`flex-1 py-2 rounded-lg text-sm transition-colors ${
                          eventDuration === dur
                            ? 'bg-indigo-500 text-white'
                            : 'bg-white/5 text-white/60 hover:bg-white/10'
                        }`}
                      >
                        {dur < 60 ? `${dur}m` : `${dur / 60}h`}
                      </button>
                    ))}
                  </div>
                </div>
                
                <div>
                  <label className="block text-sm text-white/60 mb-2">
                    <Clock className="w-4 h-4 inline mr-1" />
                    Remind me before
                  </label>
                  <div className="flex gap-2 flex-wrap">
                    {[5, 15, 30, 60, 120].map(mins => (
                      <button
                        key={mins}
                        onClick={() => setEventReminder(mins)}
                        className={`px-3 py-2 rounded-lg text-sm transition-colors ${
                          eventReminder === mins
                            ? 'bg-amber-500 text-white'
                            : 'bg-white/5 text-white/60 hover:bg-white/10'
                        }`}
                      >
                        {mins < 60 ? `${mins} min` : `${mins / 60} hr`}
                      </button>
                    ))}
                    <button
                      onClick={() => setEventReminder(0)}
                      className={`px-3 py-2 rounded-lg text-sm transition-colors ${
                        eventReminder === 0
                          ? 'bg-gray-500 text-white'
                          : 'bg-white/5 text-white/60 hover:bg-white/10'
                      }`}
                    >
                      None
                    </button>
                  </div>
                </div>
                
                {/* Conflict Warning */}
                {conflictWarning && (
                  <div className="flex items-center gap-2 p-3 bg-red-500/20 border border-red-500/30 rounded-xl">
                    <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0" />
                    <p className="text-sm text-red-300">{conflictWarning}</p>
                  </div>
                )}
                
                {/* Pending text preview */}
                {pendingText && !editingEventId && (
                  <div className="p-3 bg-indigo-500/10 rounded-xl border border-indigo-500/20">
                    <p className="text-xs text-indigo-300 mb-1">Adding task:</p>
                    <p className="text-sm text-white truncate">"{pendingText}"</p>
                  </div>
                )}
              </div>
              
              <div className="flex gap-3 mt-6">
                <button
                  onClick={() => {
                    setShowEventModal(false);
                    setConflictWarning(null);
                    setEditingEventId(null);
                    setPendingCalendarAlbum(null);
                    // If opened via context menu for calendar, close entire panel
                    if (targetCalendarAlbumId) {
                      setPendingText('');
                      setPendingSourceUrl('');
                      setPendingSourceTitle('');
                      onClose();
                    }
                  }}
                  className="flex-1 px-4 py-3 bg-white/5 hover:bg-white/10 text-white rounded-xl transition-colors"
                >
                  Cancel
                </button>
                {editingEventId && (
                  <button
                    onClick={async () => {
                      if (editingEventId && selectedAlbum) {
                        await window.lockin.deleteAlbumItem?.(editingEventId);
                        loadAlbumItems(selectedAlbum.id);
                        loadAlbums();
                        setShowEventModal(false);
                        setEditingEventId(null);
                      }
                    }}
                    className="px-4 py-3 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-xl transition-colors"
                  >
                    Delete
                  </button>
                )}
                <button
                  onClick={handleAddCalendarEvent}
                  disabled={!eventTitle.trim() || !eventDate || !!conflictWarning}
                  className="flex-1 px-4 py-3 bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl transition-colors"
                >
                  {editingEventId ? 'Update' : 'Schedule'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

export default AlbumPanel;
