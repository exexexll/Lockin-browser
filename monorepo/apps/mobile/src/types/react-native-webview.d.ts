declare module 'react-native-webview' {
  import React, { Component, RefObject } from 'react';
  import { ViewProps, NativeSyntheticEvent } from 'react-native';

  export interface WebViewNavigation {
    url: string;
    title: string;
    loading: boolean;
    canGoBack: boolean;
    canGoForward: boolean;
  }

  export interface WebViewProgressEvent {
    progress: number;
  }

  export interface WebViewErrorEvent {
    domain?: string;
    code: number;
    description: string;
  }

  export interface WebViewScrollEvent {
    contentOffset: { x: number; y: number };
    contentSize: { width: number; height: number };
    layoutMeasurement: { width: number; height: number };
  }

  export interface ShouldStartLoadRequest {
    url: string;
    title: string;
    navigationType: 'click' | 'formsubmit' | 'backforward' | 'reload' | 'formresubmit' | 'other';
    isTopFrame: boolean;
    targetFrame?: boolean;
    lockIdentifier?: number;
    mainDocumentURL?: string;
  }

  export interface WebViewOpenWindowEvent {
    nativeEvent: {
      targetUrl: string;
    };
  }

  export interface WebViewProps extends ViewProps {
    source?: { uri: string } | { html: string };
    onNavigationStateChange?: (event: WebViewNavigation) => void;
    onLoadStart?: () => void;
    onLoadEnd?: () => void;
    onLoadProgress?: (event: { nativeEvent: WebViewProgressEvent }) => void;
    onError?: (event: NativeSyntheticEvent<WebViewErrorEvent>) => void;
    onMessage?: (event: { nativeEvent: { data: string } }) => void;
    onScroll?: (event: NativeSyntheticEvent<WebViewScrollEvent>) => void;
    onShouldStartLoadWithRequest?: (request: ShouldStartLoadRequest) => boolean;
    onOpenWindow?: (event: WebViewOpenWindowEvent) => void;
    injectedJavaScript?: string;
    javaScriptEnabled?: boolean;
    startInLoadingState?: boolean;
    allowsBackForwardNavigationGestures?: boolean;
    bounces?: boolean;
    scrollEnabled?: boolean;
    mediaPlaybackRequiresUserAction?: boolean;
    allowsInlineMediaPlayback?: boolean;
    domStorageEnabled?: boolean;
    sharedCookiesEnabled?: boolean;
    cacheEnabled?: boolean;
    incognito?: boolean;
    userAgent?: string;
    originWhitelist?: string[];
    mixedContentMode?: 'never' | 'always' | 'compatibility';
    thirdPartyCookiesEnabled?: boolean;
    pullToRefreshEnabled?: boolean;
    renderLoading?: () => React.ReactElement;
    renderError?: (errorDomain: string | undefined, errorCode: number, errorDesc: string) => React.ReactElement;
    style?: any;
    ref?: RefObject<WebView>;
  }

  export class WebView extends Component<WebViewProps> {
    goBack(): void;
    goForward(): void;
    reload(): void;
    stopLoading(): void;
    injectJavaScript(script: string): void;
  }

  export default WebView;
}

