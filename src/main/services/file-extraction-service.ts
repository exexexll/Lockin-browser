/**
 * File Extraction Service
 * Extracts text from PDF and Word documents for AI summarization
 */

import * as fs from 'fs';
import * as path from 'path';

// Import types (actual imports are dynamic to handle optional dependencies)
let pdfParse: any = null;
let mammoth: any = null;

// Try to load optional dependencies
try {
  pdfParse = require('pdf-parse');
} catch (e) {
  console.log('[FileExtraction] pdf-parse not available');
}

try {
  mammoth = require('mammoth');
} catch (e) {
  console.log('[FileExtraction] mammoth not available');
}

export interface ExtractedFile {
  name: string;
  path: string;
  text: string;
  summary?: string;
  error?: string;
}

export interface FileExtractionResult {
  success: boolean;
  files: ExtractedFile[];
  combinedSummary?: string;
}

export class FileExtractionService {
  private openai: any = null;
  private maxTextLength = 10000; // Max chars to extract per file
  private maxSummaryLength = 500; // Max chars for individual summary

  constructor(openaiInstance?: any) {
    this.openai = openaiInstance;
  }

  setOpenAI(openai: any): void {
    this.openai = openai;
  }

  /**
   * Extract text from a file based on its extension
   */
  async extractText(filePath: string): Promise<{ text: string; error?: string }> {
    const ext = path.extname(filePath).toLowerCase();
    
    try {
      // Check if file exists
      if (!fs.existsSync(filePath)) {
        return { text: '', error: 'File not found' };
      }

      switch (ext) {
        case '.pdf':
          return await this.extractFromPDF(filePath);
        case '.docx':
        case '.doc':
          return await this.extractFromWord(filePath);
        case '.txt':
        case '.md':
        case '.markdown':
          return await this.extractFromText(filePath);
        default:
          // Try as plain text for unknown formats
          return await this.extractFromText(filePath);
      }
    } catch (error: any) {
      console.error(`[FileExtraction] Error extracting ${filePath}:`, error.message);
      return { text: '', error: error.message };
    }
  }

  /**
   * Extract text from PDF
   */
  private async extractFromPDF(filePath: string): Promise<{ text: string; error?: string }> {
    if (!pdfParse) {
      return { text: '', error: 'PDF parsing not available - install pdf-parse' };
    }

    try {
      const dataBuffer = fs.readFileSync(filePath);
      const data = await pdfParse(dataBuffer);
      const text = data.text || '';
      return { text: text.slice(0, this.maxTextLength) };
    } catch (error: any) {
      return { text: '', error: `PDF extraction failed: ${error.message}` };
    }
  }

  /**
   * Extract text from Word documents (.docx, .doc)
   */
  private async extractFromWord(filePath: string): Promise<{ text: string; error?: string }> {
    if (!mammoth) {
      return { text: '', error: 'Word parsing not available - install mammoth' };
    }

    try {
      const result = await mammoth.extractRawText({ path: filePath });
      const text = result.value || '';
      return { text: text.slice(0, this.maxTextLength) };
    } catch (error: any) {
      return { text: '', error: `Word extraction failed: ${error.message}` };
    }
  }

  /**
   * Extract text from plain text files
   */
  private async extractFromText(filePath: string): Promise<{ text: string; error?: string }> {
    try {
      const text = fs.readFileSync(filePath, 'utf-8');
      return { text: text.slice(0, this.maxTextLength) };
    } catch (error: any) {
      return { text: '', error: `Text extraction failed: ${error.message}` };
    }
  }

  /**
   * Summarize extracted text using AI
   */
  async summarizeText(text: string, fileName: string): Promise<string> {
    if (!this.openai || !text || text.length < 50) {
      // If no AI or text too short, return truncated text
      return text.slice(0, this.maxSummaryLength);
    }

    try {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `You are a document summarizer. Create a concise summary that captures the main topics, key concepts, and important terms from the document. Focus on what the document is about and what topics would be relevant to someone studying this material. Keep the summary under 300 words.`
          },
          {
            role: 'user',
            content: `Summarize this document "${fileName}":\n\n${text.slice(0, 6000)}`
          }
        ],
        temperature: 0.3,
        max_tokens: 400,
      });

      const summary = response.choices[0].message.content || '';
      return summary.slice(0, this.maxSummaryLength);
    } catch (error: any) {
      console.error('[FileExtraction] AI summarization failed:', error.message);
      // Fallback: return first part of text
      return text.slice(0, this.maxSummaryLength);
    }
  }

  /**
   * Process multiple files: extract text and generate summaries
   */
  async processFiles(files: Array<{ name: string; path: string } | string>): Promise<FileExtractionResult> {
    const extractedFiles: ExtractedFile[] = [];

    for (const file of files) {
      const filePath = typeof file === 'string' ? file : file.path;
      const fileName = typeof file === 'string' ? path.basename(file) : file.name;

      console.log(`[FileExtraction] Processing: ${fileName}`);

      const { text, error } = await this.extractText(filePath);
      
      if (error) {
        extractedFiles.push({
          name: fileName,
          path: filePath,
          text: '',
          error,
        });
        continue;
      }

      // Generate summary for this file
      const summary = await this.summarizeText(text, fileName);

      extractedFiles.push({
        name: fileName,
        path: filePath,
        text: text.slice(0, 2000), // Keep shorter text for storage
        summary,
      });

      console.log(`[FileExtraction] Summarized ${fileName}: ${summary.slice(0, 100)}...`);
    }

    // Generate combined summary of all files
    const combinedSummary = await this.generateCombinedSummary(extractedFiles);

    return {
      success: extractedFiles.some(f => !f.error),
      files: extractedFiles,
      combinedSummary,
    };
  }

  /**
   * Generate a combined summary of all extracted files
   */
  private async generateCombinedSummary(files: ExtractedFile[]): Promise<string> {
    const successfulFiles = files.filter(f => f.summary && !f.error);
    
    if (successfulFiles.length === 0) {
      return '';
    }

    if (successfulFiles.length === 1) {
      return successfulFiles[0].summary || '';
    }

    if (!this.openai) {
      // Without AI, just concatenate summaries
      return successfulFiles.map(f => `${f.name}: ${f.summary}`).join('\n').slice(0, 800);
    }

    try {
      const summariesText = successfulFiles
        .map(f => `File: ${f.name}\nSummary: ${f.summary}`)
        .join('\n\n');

      const response = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `Combine these document summaries into a single coherent overview. Focus on the main topics and key concepts across all documents. Keep it under 250 words.`
          },
          {
            role: 'user',
            content: summariesText.slice(0, 4000)
          }
        ],
        temperature: 0.3,
        max_tokens: 350,
      });

      return response.choices[0].message.content || '';
    } catch (error: any) {
      console.error('[FileExtraction] Combined summary failed:', error.message);
      return successfulFiles.map(f => f.summary).join(' | ').slice(0, 500);
    }
  }

  /**
   * Quick check if a file can be processed
   */
  canProcess(filePath: string): boolean {
    const ext = path.extname(filePath).toLowerCase();
    const supportedExtensions = ['.pdf', '.docx', '.doc', '.txt', '.md', '.markdown'];
    return supportedExtensions.includes(ext);
  }
}

// Singleton instance
let fileExtractionServiceInstance: FileExtractionService | null = null;

export function getFileExtractionService(): FileExtractionService {
  if (!fileExtractionServiceInstance) {
    fileExtractionServiceInstance = new FileExtractionService();
  }
  return fileExtractionServiceInstance;
}

export function initFileExtractionService(openai: any): FileExtractionService {
  const service = getFileExtractionService();
  service.setOpenAI(openai);
  return service;
}

