/**
 * Fact Extraction Service
 * 
 * Automatically extracts and learns facts about the user from conversations:
 * - Personal information (name, preferences, interests)
 * - Work/study patterns
 * - Communication style preferences
 * - Topic interests and expertise levels
 * - Behavioral patterns
 * 
 * Uses pattern matching and LLM-based extraction for comprehensive learning.
 * 
 * @module fact-extractor
 */

import { getMemoryService, SemanticMemory, ConversationMemory } from './memory-service';

// ============= Types =============

export interface ExtractedFact {
  category: FactCategory;
  fact: string;
  confidence: number;
  sourceText: string;
}

export type FactCategory = 
  | 'personal_info'      // Name, age, location, etc.
  | 'preference'         // Likes, dislikes, preferences
  | 'interest'           // Hobbies, topics of interest
  | 'work'               // Job, profession, work patterns
  | 'education'          // Studies, learning, courses
  | 'behavior'           // Communication style, habits
  | 'relationship'       // People mentioned, social context
  | 'goal'               // Goals, objectives, aspirations
  | 'schedule'           // Routines, availability
  | 'technical'          // Technical skills, tools used
  | 'context';           // Situational context

export interface ExtractionPattern {
  pattern: RegExp;
  category: FactCategory;
  extractor: (match: RegExpMatchArray, fullText: string) => ExtractedFact | null;
}

// ============= Extraction Patterns =============

const EXTRACTION_PATTERNS: ExtractionPattern[] = [
  // Personal Info - Name
  {
    pattern: /(?:my name is|i'm|i am|call me)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/i,
    category: 'personal_info',
    extractor: (match, fullText) => ({
      category: 'personal_info',
      fact: `User's name is ${match[1]}`,
      confidence: 0.9,
      sourceText: fullText,
    }),
  },
  
  // Personal Info - Location
  {
    pattern: /(?:i live in|i'm from|i'm based in|located in)\s+([A-Z][a-zA-Z\s,]+)/i,
    category: 'personal_info',
    extractor: (match, fullText) => ({
      category: 'personal_info',
      fact: `User is located in ${match[1].trim()}`,
      confidence: 0.85,
      sourceText: fullText,
    }),
  },
  
  // Work/Profession
  {
    pattern: /(?:i work as|i'm a|my job is|i do|my profession is)\s+(?:a|an)?\s*([a-zA-Z\s]+?)(?:\.|,|$|\s+at|\s+for)/i,
    category: 'work',
    extractor: (match, fullText) => ({
      category: 'work',
      fact: `User works as a ${match[1].trim()}`,
      confidence: 0.85,
      sourceText: fullText,
    }),
  },
  
  // Work - Company
  {
    pattern: /(?:i work at|i work for|employed at|employed by)\s+([A-Z][a-zA-Z\s&.]+)/i,
    category: 'work',
    extractor: (match, fullText) => ({
      category: 'work',
      fact: `User works at ${match[1].trim()}`,
      confidence: 0.85,
      sourceText: fullText,
    }),
  },
  
  // Preferences - Likes
  {
    pattern: /(?:i (?:really )?(?:like|love|enjoy|prefer))\s+([a-zA-Z\s]+?)(?:\.|,|$|because|since)/i,
    category: 'preference',
    extractor: (match, fullText) => ({
      category: 'preference',
      fact: `User likes ${match[1].trim()}`,
      confidence: 0.75,
      sourceText: fullText,
    }),
  },
  
  // Preferences - Dislikes
  {
    pattern: /(?:i (?:don't|do not|hate|dislike|can't stand))\s+([a-zA-Z\s]+?)(?:\.|,|$)/i,
    category: 'preference',
    extractor: (match, fullText) => ({
      category: 'preference',
      fact: `User dislikes ${match[1].trim()}`,
      confidence: 0.75,
      sourceText: fullText,
    }),
  },
  
  // Interests/Hobbies
  {
    pattern: /(?:i'm interested in|my hobby is|i enjoy|i'm passionate about|i'm into)\s+([a-zA-Z\s]+?)(?:\.|,|$)/i,
    category: 'interest',
    extractor: (match, fullText) => ({
      category: 'interest',
      fact: `User is interested in ${match[1].trim()}`,
      confidence: 0.8,
      sourceText: fullText,
    }),
  },
  
  // Education - Studying
  {
    pattern: /(?:i'm studying|i study|i'm learning|taking a course in)\s+([a-zA-Z\s]+?)(?:\.|,|$|\s+at)/i,
    category: 'education',
    extractor: (match, fullText) => ({
      category: 'education',
      fact: `User is studying ${match[1].trim()}`,
      confidence: 0.8,
      sourceText: fullText,
    }),
  },
  
  // Education - School/University
  {
    pattern: /(?:i go to|i attend|i'm at|student at)\s+([A-Z][a-zA-Z\s]+?)(?:\.|,|$)/i,
    category: 'education',
    extractor: (match, fullText) => ({
      category: 'education',
      fact: `User attends ${match[1].trim()}`,
      confidence: 0.8,
      sourceText: fullText,
    }),
  },
  
  // Goals
  {
    pattern: /(?:i want to|i'm trying to|my goal is to|i need to|i'm working on)\s+([a-zA-Z\s]+?)(?:\.|,|$)/i,
    category: 'goal',
    extractor: (match, fullText) => ({
      category: 'goal',
      fact: `User's goal: ${match[1].trim()}`,
      confidence: 0.7,
      sourceText: fullText,
    }),
  },
  
  // Schedule/Availability
  {
    pattern: /(?:i usually|i typically|every (?:day|morning|evening|week)|i always)\s+([a-zA-Z\s]+?)(?:\.|,|$)/i,
    category: 'schedule',
    extractor: (match, fullText) => ({
      category: 'schedule',
      fact: `User's routine: ${match[0].trim()}`,
      confidence: 0.65,
      sourceText: fullText,
    }),
  },
  
  // Technical Skills
  {
    pattern: /(?:i use|i know|i'm familiar with|i code in|i program in)\s+([A-Za-z\s,+#]+?)(?:\.|$)/i,
    category: 'technical',
    extractor: (match, fullText) => ({
      category: 'technical',
      fact: `User uses/knows ${match[1].trim()}`,
      confidence: 0.8,
      sourceText: fullText,
    }),
  },
  
  // Timezone hints
  {
    pattern: /(?:it's|it is)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s+(?:here|for me|in my timezone)/i,
    category: 'personal_info',
    extractor: (match, fullText) => {
      // Could infer timezone from the time mentioned
      return {
        category: 'personal_info',
        fact: `User mentioned local time as ${match[1]}`,
        confidence: 0.6,
        sourceText: fullText,
      };
    },
  },
  
  // Language/Communication Preferences
  {
    pattern: /(?:please|i prefer|i'd like you to)\s+(?:be more|be less|use|avoid)\s+([a-zA-Z\s]+?)(?:\.|,|$)/i,
    category: 'behavior',
    extractor: (match, fullText) => ({
      category: 'behavior',
      fact: `User prefers: ${match[0].trim()}`,
      confidence: 0.8,
      sourceText: fullText,
    }),
  },
  
  // Context - Currently doing
  {
    pattern: /(?:i'm currently|right now i'm|at the moment i'm)\s+([a-zA-Z\s]+?)(?:\.|,|$)/i,
    category: 'context',
    extractor: (match, fullText) => ({
      category: 'context',
      fact: `User is currently ${match[1].trim()}`,
      confidence: 0.7,
      sourceText: fullText,
    }),
  },
];

// ============= Topic Extraction =============

const TOPIC_KEYWORDS: Record<string, string[]> = {
  'programming': ['code', 'coding', 'programming', 'developer', 'software', 'api', 'bug', 'debug', 'function', 'variable', 'class', 'javascript', 'python', 'typescript', 'react', 'node'],
  'work': ['work', 'job', 'meeting', 'deadline', 'project', 'team', 'boss', 'colleague', 'office', 'remote', 'productivity'],
  'study': ['study', 'learn', 'course', 'exam', 'assignment', 'homework', 'school', 'university', 'college', 'class', 'lecture'],
  'research': ['research', 'find', 'search', 'looking for', 'information', 'article', 'paper', 'source'],
  'writing': ['write', 'writing', 'article', 'blog', 'essay', 'document', 'draft', 'edit'],
  'health': ['health', 'exercise', 'workout', 'diet', 'sleep', 'stress', 'wellness', 'meditation'],
  'finance': ['money', 'budget', 'invest', 'savings', 'expense', 'income', 'financial', 'stock'],
  'travel': ['travel', 'trip', 'vacation', 'flight', 'hotel', 'destination', 'tourist'],
  'entertainment': ['movie', 'music', 'game', 'show', 'watch', 'listen', 'play', 'entertainment'],
  'social': ['friend', 'family', 'relationship', 'party', 'event', 'social', 'people'],
};

// ============= Fact Extractor Service =============

export class FactExtractor {
  private extractionQueue: ConversationMemory[] = [];
  private isProcessing: boolean = false;
  private batchSize: number = 10;

  constructor() {}

  // ============= Pattern-Based Extraction =============

  /**
   * Extract facts from a message using patterns
   */
  extractFromMessage(message: ConversationMemory): ExtractedFact[] {
    const facts: ExtractedFact[] = [];
    const content = message.content;

    // Only extract from user messages
    if (message.role !== 'user') return facts;

    // Apply all patterns
    for (const pattern of EXTRACTION_PATTERNS) {
      const match = content.match(pattern.pattern);
      if (match) {
        const fact = pattern.extractor(match, content);
        if (fact && this.isValidFact(fact)) {
          facts.push(fact);
        }
      }
    }

    return facts;
  }

  /**
   * Extract topics from text
   */
  extractTopics(text: string): string[] {
    const topics: string[] = [];
    const lowerText = text.toLowerCase();

    for (const [topic, keywords] of Object.entries(TOPIC_KEYWORDS)) {
      for (const keyword of keywords) {
        if (lowerText.includes(keyword)) {
          if (!topics.includes(topic)) {
            topics.push(topic);
          }
          break;
        }
      }
    }

    return topics;
  }

  /**
   * Analyze sentiment of text (simplified)
   */
  analyzeSentiment(text: string): 'positive' | 'negative' | 'neutral' {
    const lowerText = text.toLowerCase();
    
    const positiveWords = ['great', 'good', 'awesome', 'excellent', 'love', 'like', 'happy', 'thank', 'thanks', 'perfect', 'amazing', 'wonderful', 'fantastic'];
    const negativeWords = ['bad', 'terrible', 'awful', 'hate', 'dislike', 'frustrated', 'angry', 'annoyed', 'disappointed', 'problem', 'issue', 'bug', 'broken', 'wrong'];
    
    let positiveCount = 0;
    let negativeCount = 0;
    
    for (const word of positiveWords) {
      if (lowerText.includes(word)) positiveCount++;
    }
    for (const word of negativeWords) {
      if (lowerText.includes(word)) negativeCount++;
    }
    
    if (positiveCount > negativeCount + 1) return 'positive';
    if (negativeCount > positiveCount + 1) return 'negative';
    return 'neutral';
  }

  /**
   * Calculate importance score for a message
   */
  calculateImportance(message: ConversationMemory, extractedFacts: ExtractedFact[]): number {
    let importance = 0.5; // Base importance
    
    // Boost for messages with extracted facts
    importance += extractedFacts.length * 0.1;
    
    // Boost for longer messages (likely more substantive)
    if (message.content.length > 200) importance += 0.1;
    if (message.content.length > 500) importance += 0.1;
    
    // Boost for questions (user seeking information)
    if (message.content.includes('?')) importance += 0.1;
    
    // Boost for personal information
    if (extractedFacts.some(f => f.category === 'personal_info')) {
      importance += 0.15;
    }
    
    // Cap at 1.0
    return Math.min(1.0, importance);
  }

  // ============= Batch Processing =============

  /**
   * Queue a message for fact extraction
   */
  queueForExtraction(message: ConversationMemory): void {
    this.extractionQueue.push(message);
    
    if (!this.isProcessing) {
      this.processQueue();
    }
  }

  /**
   * Process queued messages
   */
  private async processQueue(): Promise<void> {
    if (this.isProcessing || this.extractionQueue.length === 0) return;
    
    this.isProcessing = true;
    
    try {
      while (this.extractionQueue.length > 0) {
        const batch = this.extractionQueue.splice(0, this.batchSize);
        await this.processBatch(batch);
      }
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * Process a batch of messages
   */
  private async processBatch(messages: ConversationMemory[]): Promise<void> {
    const memoryService = getMemoryService();
    
    for (const message of messages) {
      // Extract facts
      const facts = this.extractFromMessage(message);
      
      // Store each fact
      for (const fact of facts) {
        try {
          await memoryService.storeFact({
            category: fact.category,
            fact: fact.fact,
            confidence: fact.confidence,
            sourceIds: [message.id],
          });
        } catch (error) {
          console.error('[FactExtractor] Failed to store fact:', error);
        }
      }
    }
  }

  // ============= Validation =============

  private isValidFact(fact: ExtractedFact): boolean {
    // Check minimum length
    if (fact.fact.length < 10) return false;
    
    // Check confidence threshold
    if (fact.confidence < 0.5) return false;
    
    // Check for overly generic facts
    const genericPhrases = ['something', 'stuff', 'things', 'it', 'that'];
    const lowerFact = fact.fact.toLowerCase();
    for (const phrase of genericPhrases) {
      if (lowerFact.endsWith(phrase)) return false;
    }
    
    return true;
  }

  // ============= LLM-Based Extraction (Optional Enhancement) =============

  /**
   * Use LLM to extract facts (for complex conversations)
   * This would call the OpenAI API to extract nuanced facts
   */
  async extractWithLLM(
    messages: ConversationMemory[],
    openaiService: any
  ): Promise<ExtractedFact[]> {
    if (!openaiService?.isAvailable?.()) {
      return [];
    }

    const conversationText = messages
      .map(m => `${m.role.toUpperCase()}: ${m.content}`)
      .join('\n\n');

    const prompt = `Analyze this conversation and extract facts about the user. Return a JSON array of facts.

CONVERSATION:
${conversationText}

Extract facts in these categories:
- personal_info: Name, location, age, timezone
- preference: Likes, dislikes, preferences
- interest: Hobbies, topics of interest
- work: Job, profession, company
- education: Studies, school
- goal: Goals, objectives
- technical: Technical skills, tools
- behavior: Communication preferences

Return JSON array like:
[{"category": "...", "fact": "...", "confidence": 0.0-1.0}]

Only include facts you're confident about. Be specific.`;

    try {
      const result = await openaiService.createChatCompletion({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: 'You are a fact extraction assistant. Extract user facts from conversations accurately. Return valid JSON only.' },
          { role: 'user', content: prompt },
        ],
        temperature: 0.3,
        max_tokens: 1000,
      });

      if (result.content) {
        // Extract JSON from response
        const jsonMatch = result.content.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]) as Array<{
            category: string;
            fact: string;
            confidence: number;
          }>;

          return parsed.map(p => ({
            category: p.category as FactCategory,
            fact: p.fact,
            confidence: p.confidence,
            sourceText: conversationText,
          })).filter(f => this.isValidFact(f));
        }
      }
    } catch (error) {
      console.error('[FactExtractor] LLM extraction failed:', error);
    }

    return [];
  }
}

// ============= Singleton Export =============

let factExtractorInstance: FactExtractor | null = null;

export function getFactExtractor(): FactExtractor {
  if (!factExtractorInstance) {
    factExtractorInstance = new FactExtractor();
  }
  return factExtractorInstance;
}
