/**
 * Reproducer for facebook/react-native#56339
 *
 * On iOS new architecture in React Native >= 0.83.0, the `runJsBundleStart`
 * performance marker is dropped on every JS reload while `runJsBundleEnd`
 * is still emitted. Calling `performance.measure(...)` between them throws:
 *
 *   Failed to execute 'measure' on 'Performance': The mark
 *   'runJsBundleStart' does not exist.
 *
 * Cold launch works correctly. The bug only manifests after pressing R in
 * the dev menu (or any JS-only reload).
 *
 * Root cause: PR facebook/react-native#54255 added APP_STARTUP_START to
 * ReactInstance::loadScript. Its handler in StartupLogger::logStartupEvent
 * calls reset() which NaN-clears all six startup fields, but only AFTER
 * RUN_JS_BUNDLE_START's NaN guard has already rejected the new value.
 * RUN_JS_BUNDLE_STOP fires after the reset and populates correctly,
 * leaving runJSBundleStartTime as NaN.
 *
 * react-native-performance reads from StartupLogger and casts NaN double
 * to int64_t, producing 0 on ARM64. The iOS native module then silently
 * drops the mark via `if (mediaTime == 0) return;` in
 * RNPerformanceManager.mm::emitMarkNamed:withMediaTime:.
 */

import { useEffect, useState } from 'react';
import {
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import performance, { PerformanceObserver } from 'react-native-performance';

type Result = {
  status: 'pending' | 'success' | 'error';
  message: string;
  durationMs?: number;
};

function App() {
  const isDarkMode = useColorScheme() === 'dark';
  const [result, setResult] = useState<Result>({
    status: 'pending',
    message: 'Waiting for runJsBundleEnd marker...',
  });

  useEffect(() => {
    const observer = new PerformanceObserver(list => {
      const entries = list.getEntries();
      if (!entries.find(entry => entry.name === 'runJsBundleEnd')) {
        return;
      }

      try {
        performance.measure(
          'runJsBundle',
          'runJsBundleStart',
          'runJsBundleEnd',
        );
        const measurement = performance.getEntriesByName('runJsBundle')[0];
        setResult({
          status: 'success',
          message: '✅ measure() succeeded',
          durationMs: measurement.duration,
        });
      } catch (error) {
        setResult({
          status: 'error',
          message: `❌ ${(error as Error).message}`,
        });
      }
    });

    observer.observe({ type: 'react-native-mark', buffered: true });
  }, []);

  const startMarks = performance.getEntriesByName('runJsBundleStart');
  const endMarks = performance.getEntriesByName('runJsBundleEnd');

  return (
    <SafeAreaView style={[styles.container, isDarkMode && styles.containerDark]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.title, isDarkMode && styles.textDark]}>
          runJsBundleStart Reload Bug
        </Text>
        <Text style={[styles.subtitle, isDarkMode && styles.textDark]}>
          facebook/react-native#56339
        </Text>

        <View style={styles.section}>
          <Text style={[styles.label, isDarkMode && styles.textDark]}>
            Status
          </Text>
          <Text
            style={[
              styles.value,
              isDarkMode && styles.textDark,
              result.status === 'success' && styles.success,
              result.status === 'error' && styles.error,
            ]}
          >
            {result.message}
          </Text>
          {result.durationMs !== undefined && (
            <Text style={[styles.value, isDarkMode && styles.textDark]}>
              Duration: {result.durationMs.toFixed(2)}ms
            </Text>
          )}
        </View>

        <View style={styles.section}>
          <Text style={[styles.label, isDarkMode && styles.textDark]}>
            performance.getEntriesByName(...)
          </Text>
          <Text style={[styles.value, isDarkMode && styles.textDark]}>
            runJsBundleStart: {startMarks.length} entries
          </Text>
          <Text style={[styles.value, isDarkMode && styles.textDark]}>
            runJsBundleEnd: {endMarks.length} entries
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={[styles.label, isDarkMode && styles.textDark]}>
            Steps to reproduce
          </Text>
          <Text style={[styles.value, isDarkMode && styles.textDark]}>
            1. Build and launch on iOS (new arch). Status shows ✅
          </Text>
          <Text style={[styles.value, isDarkMode && styles.textDark]}>
            2. Press R in the dev menu to reload JS.
          </Text>
          <Text style={[styles.value, isDarkMode && styles.textDark]}>
            3. Status now shows ❌ "The mark 'runJsBundleStart' does not exist"
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  containerDark: {
    backgroundColor: '#000000',
  },
  content: {
    padding: 24,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#000',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 14,
    color: '#666',
    marginBottom: 24,
  },
  section: {
    marginBottom: 24,
    paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ccc',
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: '#666',
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  value: {
    fontSize: 15,
    color: '#000',
    marginBottom: 4,
    fontFamily: 'Menlo',
  },
  textDark: {
    color: '#fff',
  },
  success: {
    color: '#0a7d20',
  },
  error: {
    color: '#c41e3a',
  },
});

export default App;
