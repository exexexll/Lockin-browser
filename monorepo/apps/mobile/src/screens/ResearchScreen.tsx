import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  Alert,
  ScrollView,
  Dimensions,
  Animated,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  Modal,
  Image,
  ActionSheetIOS,
} from 'react-native';
import { WebView } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { syncService, ResearchResult, ResearchWorkspace, Device, HistoryEntry } from '../services/sync';
import { COLORS } from '../constants/theme';

// Attachment types
interface Attachment {
  id: string;
  type: 'image' | 'document';
  uri: string;
  name: string;
  mimeType?: string;
  size?: number;
}

const { width: SCREEN_WIDTH } = Dimensions.get('window');

// Album colors for categorized results
const ALBUM_COLORS = [
  { name: 'Indigo', bg: 'rgba(99, 102, 241, 0.15)', border: '#6366f1', text: '#a5b4fc' },
  { name: 'Rose', bg: 'rgba(244, 63, 94, 0.15)', border: '#f43f5e', text: '#fda4af' },
  { name: 'Amber', bg: 'rgba(245, 158, 11, 0.15)', border: '#f59e0b', text: '#fcd34d' },
  { name: 'Emerald', bg: 'rgba(16, 185, 129, 0.15)', border: '#10b981', text: '#6ee7b7' },
  { name: 'Violet', bg: 'rgba(139, 92, 246, 0.15)', border: '#8b5cf6', text: '#c4b5fd' },
  { name: 'Cyan', bg: 'rgba(6, 182, 212, 0.15)', border: '#06b6d4', text: '#67e8f9' },
];

// Chat message types
interface ChatMessage {
  id: string;
  type: 'user' | 'assistant' | 'sources' | 'followup';
  content: string;
  timestamp: Date;
  sources?: ResearchResult[];
  followups?: string[];
  isLoading?: boolean;
  isStreaming?: boolean;
  context?: string; // Previous conversation context
}

interface ResearchAlbum {
  id: string;
  name: string;
  color: typeof ALBUM_COLORS[0];
  sources: ResearchResult[];
  selected: boolean;
}

export default function ResearchScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  
  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [conversationContext, setConversationContext] = useState('');
  
  // Source selection for sync
  const [albums, setAlbums] = useState<ResearchAlbum[]>([]);
  const [selectedSources, setSelectedSources] = useState<Set<string>>(new Set());
  
  // Device state
  const [devices, setDevices] = useState<Device[]>([]);
  const [selectedDevice, setSelectedDevice] = useState<string | null>(null);
  
  // UI state
  const [showSourcePreview, setShowSourcePreview] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewTitle, setPreviewTitle] = useState('');
  const [showSyncOptions, setShowSyncOptions] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  
  // Attachments
  const [attachments, setAttachments] = useState<Attachment[]>([]);

  // Refs
  const flatListRef = useRef<FlatList>(null);
  const inputRef = useRef<TextInput>(null);

  // Track keyboard visibility
  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardWillShow', () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener('keyboardWillHide', () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    // Only load devices when connected
    if (syncService.isOnline()) {
    loadDevices();
    }
    
    // Also listen for connection to load devices
    const unsubConnect = syncService.on('connected', () => {
      loadDevices();
    });
    
    return () => {
      unsubConnect();
    };
  }, []);

  const loadDevices = async () => {
    // Check if online before making authenticated request
    if (!syncService.isOnline()) {
      console.log('[Research] Not connected, skipping device load');
      return;
    }
    
    try {
      const deviceList = await syncService.getDevices();
      setDevices(deviceList);
      const onlineDesktop = deviceList.find(d => d.type === 'desktop' && d.is_online);
      if (onlineDesktop) setSelectedDevice(onlineDesktop.id);
    } catch (error) {
      console.warn('[Research] Failed to load devices:', error);
    }
  };

  // Pick image from camera or gallery
  const pickImage = async (useCamera: boolean = false) => {
    try {
      // Request permissions
      if (useCamera) {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Permission Required', 'Camera access is needed to take photos.');
          return;
        }
      } else {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Permission Required', 'Photo library access is needed to select images.');
          return;
        }
      }

      const result = useCamera
        ? await ImagePicker.launchCameraAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            allowsEditing: true,
            quality: 0.8,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            allowsEditing: true,
            quality: 0.8,
            allowsMultipleSelection: true,
            selectionLimit: 5,
          });

      if (!result.canceled && result.assets) {
        const newAttachments: Attachment[] = result.assets.map((asset: any, idx: number) => ({
          id: `img-${Date.now()}-${idx}`,
          type: 'image' as const,
          uri: asset.uri,
          name: asset.fileName || `image-${idx + 1}.jpg`,
          mimeType: asset.mimeType || 'image/jpeg',
          size: asset.fileSize,
        }));
        setAttachments(prev => [...prev, ...newAttachments].slice(0, 5)); // Max 5 attachments
      }
    } catch (error) {
      console.error('Image picker error:', error);
      Alert.alert('Error', 'Failed to pick image');
    }
  };

  // Pick document (PDF, etc.)
  const pickDocument = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'text/plain', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
        multiple: true,
      });

      if (!result.canceled && result.assets) {
        const newAttachments: Attachment[] = result.assets.map((asset: any, idx: number) => ({
          id: `doc-${Date.now()}-${idx}`,
          type: 'document' as const,
          uri: asset.uri,
          name: asset.name,
          mimeType: asset.mimeType,
          size: asset.size,
        }));
        setAttachments(prev => [...prev, ...newAttachments].slice(0, 5)); // Max 5 attachments
      }
    } catch (error) {
      console.error('Document picker error:', error);
      Alert.alert('Error', 'Failed to pick document');
    }
  };

  // Show attachment options
  const showAttachmentOptions = () => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ['Cancel', 'Take Photo', 'Choose from Library', 'Upload Document'],
          cancelButtonIndex: 0,
        },
        (buttonIndex) => {
          if (buttonIndex === 1) pickImage(true);
          else if (buttonIndex === 2) pickImage(false);
          else if (buttonIndex === 3) pickDocument();
        }
      );
    } else {
      Alert.alert(
        'Add Attachment',
        'Choose an option',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Take Photo', onPress: () => pickImage(true) },
          { text: 'Choose from Library', onPress: () => pickImage(false) },
          { text: 'Upload Document', onPress: () => pickDocument() },
        ]
      );
    }
  };

  // Remove attachment
  const removeAttachment = (id: string) => {
    setAttachments(prev => prev.filter(a => a.id !== id));
  };

  const handleSend = async (query?: string) => {
    const userMessage = (query || inputText).trim();
    if (!userMessage && attachments.length === 0) return;
    if (isProcessing) return;
    
    // Build message with attachments info
    let messageContent = userMessage;
    const currentAttachments = [...attachments];
    
    if (currentAttachments.length > 0) {
      const attachmentNames = currentAttachments.map(a => a.name).join(', ');
      if (userMessage) {
        messageContent = `${userMessage}\n[Attached: ${attachmentNames}]`;
      } else {
        messageContent = `Analyze these files: ${attachmentNames}`;
      }
    }
    
    setInputText('');
    setAttachments([]);
    Keyboard.dismiss();
    
    // Add user message
    const userMsgId = `user-${Date.now()}`;
    setMessages(prev => [...prev, {
      id: userMsgId,
      type: 'user',
      content: messageContent,
      timestamp: new Date(),
    }]);
    
    // Add loading message
    const loadingMsgId = `loading-${Date.now()}`;
    setMessages(prev => [...prev, {
      id: loadingMsgId,
      type: 'assistant',
      content: currentAttachments.length > 0 ? 'Analyzing attachments...' : 'Searching...',
      timestamp: new Date(),
      isLoading: true,
    }]);
    
    setIsProcessing(true);
    scrollToEnd();
    
    try {
      // Convert attachments to base64 for API
      console.log('[Research] Converting attachments, count:', currentAttachments.length);
      const attachmentsForApi = await Promise.all(
        currentAttachments.map(async (a, idx) => {
          try {
            console.log(`[Research] Processing attachment ${idx + 1}:`, { uri: a.uri?.slice(0, 50), type: a.type, name: a.name });
            // Read file as base64
            const response = await fetch(a.uri);
            const blob = await response.blob();
            console.log(`[Research] Blob size for ${a.name}:`, blob.size);
            
            const base64 = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onloadend = () => {
                const result = reader.result as string;
                console.log(`[Research] Base64 data length for ${a.name}:`, result.length);
                resolve(result); // Full data URL
              };
              reader.readAsDataURL(blob);
            });
            
            return {
              type: a.type,
              name: a.name,
              mimeType: a.mimeType,
              data: base64,
            };
          } catch (e) {
            console.error('[Research] Failed to read attachment:', a.name, e);
            return null;
          }
        })
      );
      
      const validAttachments = attachmentsForApi.filter(a => a !== null);
      console.log('[Research] Valid attachments prepared:', validAttachments.length);
      
      await handleWebResearch(userMessage, loadingMsgId, validAttachments);
      
      // Update conversation context for follow-ups
      setConversationContext(prev => 
        prev ? `${prev}\nUser: ${userMessage}` : `User: ${userMessage}`
      );
    } catch (error: any) {
      setMessages(prev => {
        const filtered = prev.filter(m => m.id !== loadingMsgId);
        return [...filtered, {
          id: `error-${Date.now()}`,
          type: 'assistant',
          content: error.message || 'Something went wrong. Please try again.',
          timestamp: new Date(),
        }];
      });
    } finally {
      setIsProcessing(false);
      scrollToEnd();
    }
  };

  const handleWebResearch = async (
    query: string, 
    loadingMsgId: string,
    attachmentsData?: Array<{ type: string; name: string; mimeType?: string; data: string } | null>
  ) => {
    // React Native doesn't support ReadableStream for SSE streaming
    // Use the standard polling-based approach instead
    const validAttachments = attachmentsData?.filter(a => a !== null) as Array<{
      type: 'image' | 'document';
      name: string;
      mimeType?: string;
      data: string;
    }> | undefined;
    
    // Log attachment info for debugging
    console.log('[Research] Starting with attachments:', validAttachments?.map(a => ({ type: a.type, name: a.name, hasData: !!a.data })));
    
    await handleWebResearchFallback(query, loadingMsgId, validAttachments);
  };

  // Main research handler using polling (React Native doesn't support SSE streaming)
  const handleWebResearchFallback = async (
    query: string, 
    loadingMsgId: string,
    validAttachments?: Array<{
      type: 'image' | 'document';
      name: string;
      mimeType?: string;
      data: string;
    }>
  ) => {
    const updateStatus = (status: string) => {
      setMessages(prev => prev.map(m => 
        m.id === loadingMsgId ? { ...m, content: status } : m
      ));
    };
    
    // Show what we're doing
    if (validAttachments && validAttachments.length > 0) {
      updateStatus(`Analyzing ${validAttachments.length} file(s) with AI Vision...`);
    } else {
      updateStatus('Starting research...');
    }
    
    console.log('[Research] Creating workspace with query:', query.slice(0, 50));
    console.log('[Research] Attachments:', validAttachments?.length || 0);
    
    const workspace = await syncService.createResearch(query, {
      attachments: validAttachments,
      conversationContext: conversationContext || undefined,
    });
    
    console.log('[Research] Workspace created:', workspace.id);
    
    let status = workspace.status;
      let attempts = 0;
    let finalWorkspace = workspace;

    while (status !== 'ready' && status !== 'failed' && attempts < 90) {
        await new Promise(r => setTimeout(r, 1000));
        attempts++;
        
        try {
        finalWorkspace = await syncService.getResearchStatus(workspace.id);
        status = finalWorkspace.status;
        
        // Show detailed progress
        const progress = finalWorkspace.progress || 0;
        let statusText = getStatusMessage(status);
        if (progress > 0 && progress < 100) {
          statusText = `${statusText} (${progress}%)`;
        }
        updateStatus(statusText);
        
        console.log('[Research] Status:', status, 'Progress:', progress);
      } catch (e) {
        console.error('[Research] Poll error:', e);
      }
    }
    
    console.log('[Research] Final status:', status, 'Results:', finalWorkspace.results?.length || 0);
    
    // Create streaming effect for the summary
    const streamingMsgId = `streaming-${Date.now()}`;
    
    setMessages(prev => {
      const filtered = prev.filter(m => m.id !== loadingMsgId);
      const newMessages: ChatMessage[] = [...filtered];
      
      if (status === 'ready' && finalWorkspace.results && finalWorkspace.results.length > 0) {
        const newAlbums = categorizeIntoAlbums(finalWorkspace.results);
        setAlbums(newAlbums);
        
        // Add the AI summary with streaming effect simulation
        newMessages.push({
          id: streamingMsgId,
          type: 'assistant',
          content: '', // Will be filled by streaming simulation
          timestamp: new Date(),
          isStreaming: true,
        });
        
        return newMessages;
      } else {
        newMessages.push({
          id: `empty-${Date.now()}`,
          type: 'assistant',
          content: status === 'failed' 
            ? (finalWorkspace.error_message || "Research failed. Please try again.")
            : "Couldn't find relevant sources. Try rephrasing your query.",
          timestamp: new Date(),
        });
        return newMessages;
      }
    });
    
    // Simulate streaming effect for the summary
    if (status === 'ready' && finalWorkspace.ai_summary) {
      const fullText = finalWorkspace.ai_summary;
      let displayedText = '';
      const chunkSize = 3; // characters per update
      const delay = 10; // ms between updates
      
      for (let i = 0; i < fullText.length; i += chunkSize) {
        displayedText = fullText.slice(0, i + chunkSize);
        setMessages(prev => prev.map(m => 
          m.id === streamingMsgId ? { ...m, content: displayedText } : m
        ));
        await new Promise(r => setTimeout(r, delay));
      }
      
      // Final update with full text and streaming complete
      setMessages(prev => {
        const updated = prev.map(m => 
          m.id === streamingMsgId ? { ...m, content: fullText, isStreaming: false } : m
        );
        
        // Add sources and followups
        if (finalWorkspace.results && finalWorkspace.results.length > 0) {
          updated.push({
            id: `sources-${Date.now()}`,
            type: 'sources',
            content: '',
            timestamp: new Date(),
            sources: finalWorkspace.results,
          });
          
          updated.push({
            id: `followup-${Date.now()}`,
            type: 'followup',
            content: '',
            timestamp: new Date(),
            followups: generateFollowups(query, finalWorkspace.results),
          });
        }
        
        return updated;
      });
      
      setConversationContext(ctx => 
        `${ctx}\nAI: ${fullText.slice(0, 200)}`
      );
      
      scrollToEnd();
    }
  };

  const categorizeIntoAlbums = (sources: ResearchResult[]): ResearchAlbum[] => {
    const categoryMap: { [key: string]: ResearchResult[] } = {};

    sources.forEach(source => {
      const category = source.category || 'General';
      if (!categoryMap[category]) {
        categoryMap[category] = [];
      }
      categoryMap[category].push(source);
    });
    
    return Object.entries(categoryMap).map(([name, sources], index) => ({
      id: `album-${index}`,
      name,
      color: ALBUM_COLORS[index % ALBUM_COLORS.length],
      sources,
      selected: false,
    }));
  };

  const generateFollowups = (query: string, results: ResearchResult[]): string[] => {
    const baseFollowups = [
      `Tell me more about ${query}`,
      'Compare the top sources',
      'What are the key takeaways?',
    ];
    
    // Add category-specific followups
    const categories = [...new Set(results.map(r => r.category).filter(Boolean))];
    if (categories.length > 1) {
      baseFollowups.push(`Focus on ${categories[0]} sources`);
    }

    return baseFollowups.slice(0, 4);
  };

  const getStatusMessage = (status: string): string => {
    switch (status) {
      case 'pending': return 'Initializing...';
      case 'understanding_query': return 'Understanding your query...';
      case 'searching': return 'Searching the web...';
      case 'scraping': return 'Gathering information...';
      case 'analyzing': return 'Analyzing results...';
      case 'ranking': return 'Ranking by relevance...';
      case 'preparing_tabs': return 'Preparing results...';
      default: return 'Processing...';
    }
  };

  const scrollToEnd = () => {
    setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
  };

  const handleSourcePress = (source: ResearchResult) => {
    setPreviewUrl(source.url);
    setPreviewTitle(source.title);
    setShowSourcePreview(true);
  };

  const openSourceInBrowser = (url: string, title: string) => {
    setShowSourcePreview(false);
    router.push({
      pathname: '/(tabs)/browser',
      params: { url, title },
    });
  };

  const toggleSourceSelection = (sourceId: string) => {
    setSelectedSources(prev => {
      const newSet = new Set(prev);
      if (newSet.has(sourceId)) {
        newSet.delete(sourceId);
    } else {
        newSet.add(sourceId);
    }
      return newSet;
    });
  };

  const selectAllSources = () => {
    const allSourceIds = albums.flatMap(a => a.sources.map(s => s.id || s.url));
    setSelectedSources(new Set(allSourceIds));
  };

  const clearSelection = () => {
    setSelectedSources(new Set());
  };

  const selectAlbum = (albumId: string) => {
    const album = albums.find(a => a.id === albumId);
    if (album) {
      const albumSourceIds = album.sources.map(s => s.id || s.url);
      setSelectedSources(prev => {
        const newSet = new Set(prev);
        const allSelected = albumSourceIds.every(id => newSet.has(id));
        if (allSelected) {
          albumSourceIds.forEach(id => newSet.delete(id));
        } else {
          albumSourceIds.forEach(id => newSet.add(id));
        }
        return newSet;
      });
    }
  };

  const syncSelectedToDesktop = async () => {
    if (selectedSources.size === 0) {
      Alert.alert('No Selection', 'Please select sources to sync.');
      return;
    }

    let targetDevice = selectedDevice;
    if (!targetDevice) {
      const desktops = devices.filter(d => d.type === 'desktop');
      if (desktops.length === 0) {
        Alert.alert('No Desktop', 'No desktop devices found. Please connect your desktop.');
      return;
    }
      targetDevice = desktops[0].id;
      setSelectedDevice(targetDevice);
    }
    
    try {
      const sourcesToSync = albums
        .flatMap(a => a.sources)
        .filter(s => selectedSources.has(s.id || s.url));
      
      // Group sources by album for organized sync
      const albumsWithSelectedSources = albums
        .map(a => ({
          ...a,
          sources: a.sources.filter(s => selectedSources.has(s.id || s.url))
        }))
        .filter(a => a.sources.length > 0);
      
      // Check if we should create albums or just open tabs
      if (albumsWithSelectedSources.length > 0 && albumsWithSelectedSources.some(a => a.sources.length > 1)) {
        // Create albums with tabs on desktop
        for (const album of albumsWithSelectedSources) {
          const tabData = album.sources.map(s => ({
            url: s.url,
            title: s.title,
          }));
          
          // Use unified create_album command
          await syncService.createAlbumOnDevice(
            targetDevice!,
            album.name,
            album.color.border,
            tabData
        );
        }
        
        const device = devices.find(d => d.id === targetDevice);
        Alert.alert(
          'Synced',
          `Created ${albumsWithSelectedSources.length} album(s) with ${sourcesToSync.length} tabs on ${device?.name || 'desktop'}`
        );
      } else {
        // Just open tabs without albums using unified open_tabs command
        const tabData = sourcesToSync.map(s => ({
          url: s.url,
          title: s.title,
        }));
        
        const result = await syncService.openTabsOnDevice(targetDevice!, tabData);
        const device = devices.find(d => d.id === targetDevice);
        
        if (result.delivered) {
          Alert.alert('Synced', `Opened ${sourcesToSync.length} tab(s) on ${device?.name || 'desktop'}`);
        } else if (result.queued) {
          Alert.alert('Queued', 'Desktop is offline. Tabs will open when it comes online.');
      }
    }
      
      setShowSyncOptions(false);
      clearSelection();
    } catch (error: any) {
      Alert.alert('Sync Error', error.message || 'Failed to sync tabs');
    }
  };

  const getDomain = (url: string): string => {
    try {
      return new URL(url).hostname.replace('www.', '');
    } catch {
      return url;
    }
  };

  const newConversation = () => {
    setMessages([]);
    setAlbums([]);
    setSelectedSources(new Set());
    setConversationContext('');
  };

  // Render message based on type
  const renderMessage = ({ item: msg }: { item: ChatMessage }) => {
    switch (msg.type) {
      case 'user':
    return (
          <View style={styles.userMsgRow}>
            <View style={styles.userBubble}>
              <Text style={styles.userText}>{msg.content}</Text>
          </View>
        </View>
        );
      
      case 'assistant':
        return (
          <View style={styles.assistantMsgRow}>
            <View style={styles.aiIcon}>
              <Ionicons name="sparkles" size={16} color="#6366f1" />
        </View>
            <View style={styles.assistantBubble}>
              {msg.isLoading ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color="#6366f1" />
                  <Text style={styles.loadingText}>{msg.content}</Text>
                </View>
              ) : (
                <Text style={styles.assistantText}>{msg.content}</Text>
              )}
            </View>
          </View>
        );
      
      case 'sources':
    return (
          <View style={styles.sourcesSection}>
            {/* Sync controls */}
            <View style={styles.syncControls}>
              <TouchableOpacity onPress={selectAllSources} style={styles.syncControlBtn}>
                <Ionicons name="checkbox-outline" size={16} color="#6366f1" />
                <Text style={styles.syncControlText}>Select All</Text>
              </TouchableOpacity>
              {selectedSources.size > 0 && (
                <>
                  <TouchableOpacity onPress={clearSelection} style={styles.syncControlBtn}>
                    <Ionicons name="close-circle-outline" size={16} color="#888" />
                    <Text style={[styles.syncControlText, { color: '#888' }]}>Clear</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={syncSelectedToDesktop} style={styles.syncBtn}>
                    <Ionicons name="desktop-outline" size={16} color="#fff" />
                    <Text style={styles.syncBtnText}>Sync {selectedSources.size}</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
            
            {/* Albums */}
            {albums.map(album => (
              <View 
                key={album.id} 
                style={[styles.albumCard, { backgroundColor: album.color.bg, borderColor: album.color.border }]}
              >
        <TouchableOpacity
                  style={styles.albumHeader}
                  onPress={() => selectAlbum(album.id)}
        >
                  <View style={[styles.albumDot, { backgroundColor: album.color.border }]} />
                  <Text style={[styles.albumName, { color: album.color.text }]}>
                    {album.name} ({album.sources.length})
          </Text>
          <Ionicons
                    name={album.sources.every(s => selectedSources.has(s.id || s.url)) ? 'checkbox' : 'square-outline'} 
            size={18}
                    color={album.color.text} 
          />
        </TouchableOpacity>
                
                {album.sources.map((source, idx) => {
                  const sourceId = source.id || source.url;
                  const isSelected = selectedSources.has(sourceId);
                  return (
      <TouchableOpacity
                      key={idx} 
                      style={[styles.sourceItem, isSelected && styles.sourceItemSelected]}
                      onPress={() => handleSourcePress(source)}
                      onLongPress={() => toggleSourceSelection(sourceId)}
                    >
              <TouchableOpacity
                        onPress={() => toggleSourceSelection(sourceId)}
                        style={styles.sourceCheckbox}
              >
                        <Ionicons 
                          name={isSelected ? 'checkbox' : 'square-outline'} 
                          size={18} 
                          color={isSelected ? '#6366f1' : '#555'} 
                        />
              </TouchableOpacity>
                      <View style={styles.sourceInfo}>
                        <Text style={styles.sourceTitle} numberOfLines={2}>{source.title}</Text>
                        <Text style={styles.sourceDomain}>{getDomain(source.url)}</Text>
                        {source.relevanceScore && (
                          <Text style={styles.sourceScore}>{source.relevanceScore}% match</Text>
                        )}
        </View>
                      <Ionicons name="chevron-forward" size={16} color="#555" />
      </TouchableOpacity>
                  );
                })}
              </View>
            ))}
          </View>
  );

      case 'followup':
        return (
          <View style={styles.followupContainer}>
            <Text style={styles.followupLabel}>Ask a follow-up:</Text>
            <View style={styles.followupChips}>
              {msg.followups?.map((followup, idx) => (
          <TouchableOpacity
                  key={idx} 
                  style={styles.followupChip}
                  onPress={() => handleSend(followup)}
          >
                  <Text style={styles.followupText}>{followup}</Text>
          </TouchableOpacity>
              ))}
        </View>
            </View>
        );
      
      default:
        return null;
    }
  };

  const showEmptyState = messages.length === 0;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>QuickBrowse AI</Text>
        <View style={styles.headerActions}>
          {messages.length > 0 && (
            <TouchableOpacity onPress={newConversation} style={styles.headerBtn}>
              <Ionicons name="add-circle-outline" size={24} color="#fff" />
          </TouchableOpacity>
        )}
        </View>
      </View>

      {/* Chat Area */}
      <KeyboardAvoidingView 
        style={styles.chatArea}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
      >
        {/* Content Area - Scrollable */}
        <View style={styles.contentArea}>
          {showEmptyState ? (
            <ScrollView 
              contentContainerStyle={styles.emptyState}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.emptyIcon}>
                <Ionicons name="sparkles" size={48} color="#6366f1" />
        </View>
              <Text style={styles.emptyTitle}>QuickBrowse AI</Text>
              <Text style={styles.emptySubtitle}>
                Search any topic to get organized sources.{'\n'}
                Ask follow-up questions for deeper research.{'\n'}
                Sync selected tabs to your desktop.
              </Text>
              
              <View style={styles.quickSuggestions}>
                {[
                  "What's new in AI?",
                  "Best coding practices",
                  "Latest tech news",
                  "Research papers on ML",
                ].map((suggestion, idx) => (
        <TouchableOpacity
                    key={idx} 
                    style={styles.quickChip}
                    onPress={() => handleSend(suggestion)}
        >
                    <Text style={styles.quickChipText}>{suggestion}</Text>
        </TouchableOpacity>
                ))}
      </View>
            </ScrollView>
          ) : (
            <FlatList
              ref={flatListRef}
              data={messages}
              renderItem={renderMessage}
              keyExtractor={item => item.id}
              contentContainerStyle={styles.messagesList}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            />
          )}
        </View>

        {/* Input Area - Fixed at bottom */}
        <View style={[styles.inputArea, { paddingBottom: keyboardVisible ? 8 : Math.max(insets.bottom, 8) }]}>
          {/* Attachment previews */}
          {attachments.length > 0 && (
            <ScrollView 
              horizontal 
              showsHorizontalScrollIndicator={false} 
              style={styles.attachmentPreviewRow}
              contentContainerStyle={styles.attachmentPreviewContent}
            >
              {attachments.map(attachment => (
                <View key={attachment.id} style={styles.attachmentPreview}>
                  {attachment.type === 'image' ? (
                    <Image source={{ uri: attachment.uri }} style={styles.attachmentThumb} />
                  ) : (
                    <View style={styles.attachmentDocIcon}>
                      <Ionicons name="document-text" size={20} color="#6366f1" />
            </View>
          )}
                  <Text style={styles.attachmentName} numberOfLines={1}>
                    {attachment.name}
            </Text>
                  <TouchableOpacity 
                    style={styles.attachmentRemove}
                    onPress={() => removeAttachment(attachment.id)}
                  >
                    <Ionicons name="close-circle" size={18} color="#f43f5e" />
              </TouchableOpacity>
            </View>
              ))}
          </ScrollView>
          )}

          <View style={styles.inputRow}>
            {/* Attachment button */}
            <TouchableOpacity
              style={styles.attachBtn}
              onPress={showAttachmentOptions}
              disabled={isProcessing || attachments.length >= 5}
            >
              <Ionicons 
                name="add-circle-outline" 
                size={26} 
                color={attachments.length >= 5 ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.6)'} 
              />
            </TouchableOpacity>
            
            <TextInput
              ref={inputRef}
              style={styles.input}
              value={inputText}
              onChangeText={setInputText}
              placeholder={attachments.length > 0 ? "Add context..." : (conversationContext ? "Ask a follow-up..." : "Search anything...")}
              placeholderTextColor="rgba(255,255,255,0.4)"
              multiline
              maxLength={500}
              returnKeyType="send"
              blurOnSubmit={false}
              onSubmitEditing={() => handleSend()}
            />
            <TouchableOpacity 
              style={[styles.sendBtn, (inputText.trim() || attachments.length > 0) && styles.sendBtnActive]}
              onPress={() => handleSend()}
              disabled={(!inputText.trim() && attachments.length === 0) || isProcessing}
            >
              {isProcessing ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Ionicons name="arrow-up" size={20} color={(inputText.trim() || attachments.length > 0) ? '#fff' : 'rgba(255,255,255,0.3)'} />
              )}
            </TouchableOpacity>
          </View>
          {conversationContext && (
            <Text style={styles.contextHint}>
              Conversation active - Results build on previous queries
          </Text>
          )}
            </View>
      </KeyboardAvoidingView>
      
      {/* Source Preview Modal */}
      <Modal visible={showSourcePreview} animationType="slide">
        <View style={[styles.previewContainer, { paddingTop: insets.top }]}>
          <View style={styles.previewHeader}>
            <TouchableOpacity onPress={() => setShowSourcePreview(false)} style={styles.previewClose}>
              <Ionicons name="close" size={24} color="#fff" />
            </TouchableOpacity>
            <Text style={styles.previewTitle} numberOfLines={1}>{previewTitle}</Text>
              <TouchableOpacity
              onPress={() => openSourceInBrowser(previewUrl, previewTitle)}
              style={styles.previewOpen}
            >
              <Ionicons name="open-outline" size={20} color="#6366f1" />
            </TouchableOpacity>
                  </View>
          <WebView 
            source={{ uri: previewUrl }} 
            style={styles.previewWebView}
            startInLoadingState
            renderLoading={() => (
              <View style={styles.previewLoading}>
                <ActivityIndicator size="large" color="#6366f1" />
                </View>
            )}
          />
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0a0f',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#fff',
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  headerBtn: {
    padding: 4,
  },
  chatArea: {
    flex: 1,
  },
  contentArea: {
    flex: 1,
  },
  messagesList: {
    padding: 16,
    paddingBottom: 20,
  },
  // Empty state
  emptyState: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
    paddingVertical: 40,
  },
  emptyIcon: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: 'rgba(99, 102, 241, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  emptyTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: '#fff',
    marginBottom: 12,
  },
  emptySubtitle: {
    fontSize: 15,
    color: 'rgba(255,255,255,0.5)',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 32,
  },
  quickSuggestions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
  },
  quickChip: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  quickChipText: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 14,
  },
  // Messages
  userMsgRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: 16,
  },
  userBubble: {
    backgroundColor: '#6366f1',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 20,
    borderBottomRightRadius: 4,
    maxWidth: '85%',
  },
  userText: {
    color: '#fff',
    fontSize: 15,
    lineHeight: 21,
  },
  assistantMsgRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 16,
    gap: 10,
  },
  aiIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(99, 102, 241, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  assistantBubble: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 20,
    borderTopLeftRadius: 4,
    maxWidth: '85%',
  },
  assistantText: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 15,
    lineHeight: 21,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 14,
  },
  // Sources section
  sourcesSection: {
    marginLeft: 42,
    marginBottom: 16,
  },
  syncControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
    flexWrap: 'wrap',
  },
  syncControlBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 8,
  },
  syncControlText: {
    color: '#6366f1',
    fontSize: 12,
    fontWeight: '500',
  },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    backgroundColor: '#6366f1',
    borderRadius: 8,
  },
  syncBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  // Albums
  albumCard: {
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
  },
  albumHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  albumDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  albumName: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  sourceItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.2)',
    padding: 10,
    borderRadius: 8,
    marginBottom: 6,
    gap: 10,
  },
  sourceItemSelected: {
    backgroundColor: 'rgba(99, 102, 241, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(99, 102, 241, 0.5)',
  },
  sourceCheckbox: {
    padding: 2,
  },
  sourceInfo: {
    flex: 1,
  },
  sourceTitle: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '500',
    marginBottom: 2,
  },
  sourceDomain: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 11,
  },
  sourceScore: {
    color: '#6366f1',
    fontSize: 10,
    marginTop: 2,
  },
  // Follow-up
  followupContainer: {
    marginLeft: 42,
    marginBottom: 16,
  },
  followupLabel: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: 12,
    marginBottom: 10,
  },
  followupChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  followupChip: {
    backgroundColor: 'rgba(99, 102, 241, 0.12)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(99, 102, 241, 0.3)',
  },
  followupText: {
    color: '#a5b4fc',
    fontSize: 13,
  },
  // Input
  inputArea: {
    paddingHorizontal: 12,
    paddingTop: 8,
    backgroundColor: '#0a0a0f',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  attachBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    color: '#fff',
    fontSize: 15,
    maxHeight: 100,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnActive: {
    backgroundColor: '#6366f1',
  },
  contextHint: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: 11,
    marginTop: 6,
    textAlign: 'center',
  },
  // Attachment styles
  attachmentPreviewRow: {
    marginBottom: 8,
  },
  attachmentPreviewContent: {
    gap: 8,
  },
  attachmentPreview: {
    width: 70,
    alignItems: 'center',
  },
  attachmentThumb: {
    width: 56,
    height: 56,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  attachmentDocIcon: {
    width: 56,
    height: 56,
    borderRadius: 8,
    backgroundColor: 'rgba(99, 102, 241, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachmentName: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 10,
    marginTop: 4,
    textAlign: 'center',
    width: 60,
  },
  attachmentRemove: {
    position: 'absolute',
    top: -4,
    right: 2,
  },
  // Preview modal
  previewContainer: {
    flex: 1,
    backgroundColor: '#0a0a0f',
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  previewClose: {
    padding: 8,
  },
  previewTitle: {
    flex: 1,
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
    marginHorizontal: 8,
  },
  previewOpen: {
    padding: 8,
  },
  previewWebView: {
    flex: 1,
  },
  previewLoading: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0a0a0f',
  },
});
