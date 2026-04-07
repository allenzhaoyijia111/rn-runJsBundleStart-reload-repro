# Reproducer for facebook/react-native#56339

`runJsBundleStart` performance marker dropped on JS reload due to `APP_STARTUP_START` reset cascade in `ReactInstance::loadScript` (regression in 0.83).

**Issue:** https://github.com/facebook/react-native/issues/56339

## What it shows

On iOS new architecture in React Native ≥ 0.83.0, the `runJsBundleStart` performance marker is silently dropped on every JS reload while `runJsBundleEnd` is still emitted. Calling `performance.measure(...)` between them throws:

> Failed to execute 'measure' on 'Performance': The mark 'runJsBundleStart' does not exist.

Cold launch works correctly. The bug only manifests on JS reload (press R in the dev menu, fast refresh, or any other JS-only reload path).

## Repro

1. `cd ReproducerApp`
2. `yarn install`
3. `cd ios && pod install && cd ..`
4. `yarn ios`
5. **Cold launch:** the screen shows ✅ `measure() succeeded` with a duration in ms.
6. **Press R** in the dev menu (or shake the device → Reload).
7. The screen now shows ❌ `Failed to execute 'measure' on 'Performance': The mark 'runJsBundleStart' does not exist.`

You can also confirm the silent drop by checking the Xcode console for:

```
Ignoring mark named runJsBundleStart as timestamp is not set
```

This message is logged from `RNPerformanceManager.mm::emitMarkNamed:withMediaTime:` when the timestamp it receives from `StartupLogger::getRunJSBundleStartTime()` is 0 (which it becomes after a NaN double → int64_t cast on ARM64).

## Affected versions

- ✅ React Native 0.81.x: not affected
- ❌ React Native **0.83.0 – 0.83.4** (introduced by [#54255](https://github.com/facebook/react-native/pull/54255))
- ❌ React Native **0.84.0 – 0.84.1** (this template version)
- ❌ React Native 0.85.0-rc.7
- ❌ main (0.86 nightly)

## Root cause summary

PR [facebook/react-native#54255](https://github.com/facebook/react-native/pull/54255) added `INIT_REACT_RUNTIME_START` and `APP_STARTUP_START` calls to `ReactInstance::loadScript` to balance their `STOP` counterparts. The intent was to silence a cosmetic warning ([#53818](https://github.com/facebook/react-native/issues/53818)).

`StartupLogger::logStartupEvent`'s handler for `APP_STARTUP_START` has a hidden side-effect: if `appStartupStartTime` is already set, it calls `reset()` which NaN-clears all six startup fields. On a JS reload, the resulting sequence is:

1. `RUN_JS_BUNDLE_START` — already non-NaN from cold start → no-op
2. `INIT_REACT_RUNTIME_START` — already non-NaN → no-op
3. **`APP_STARTUP_START` — triggers `reset()` → NaN-clears all six fields**
4. (bundle evaluates)
5. `RUN_JS_BUNDLE_STOP` — NaN now → populated with fresh time ✅
6. `INIT_REACT_RUNTIME_STOP` — populated ✅
7. `APP_STARTUP_STOP` — populated ✅

Result: `runJSBundleStartTime` and `initReactRuntimeStartTime` end as NaN. Their `*EndTime` counterparts get fresh values. `react-native-performance@5.1.4` reads from `StartupLogger`, sees the NaN start fields → casts to `int64_t` → 0 → silently drops the mark via `if (mediaTime == 0) return;`.

## Suggested fix

Call `StartupLogger::reset()` explicitly at the top of the lambda in `ReactInstance::loadScript`, before the `if (hasLogger)` block:

```diff
diff --git a/packages/react-native/ReactCommon/react/runtime/ReactInstance.cpp b/packages/react-native/ReactCommon/react/runtime/ReactInstance.cpp
@@ -237,6 +237,7 @@ void ReactInstance::loadScript(
     if (beforeLoad) {
       beforeLoad(runtime);
     }
     TraceSection s("ReactInstance::loadScript");
+    ReactMarker::StartupLogger::getInstance().reset();
     bool hasLogger(ReactMarker::logTaggedMarkerBridgelessImpl != nullptr);
     if (hasLogger) {
       ReactMarker::logTaggedMarkerBridgeless(
           ReactMarker::RUN_JS_BUNDLE_START, scriptName.c_str());
```

See the [issue](https://github.com/facebook/react-native/issues/56339) for the full analysis.
