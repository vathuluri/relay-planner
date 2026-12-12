import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Alert,AppState,BackHandler,Linking,Platform,Pressable,StyleSheet,Text,View} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {WebView} from 'react-native-webview';
import {RELAY_ORIGIN,isRelayNavigation,externalHttpsOrigin} from './navigation-policy.mjs';

export default function App(){
 const web=useRef(null),canGoBack=useRef(false),promptOpen=useRef(false);
 const [loading,setLoading]=useState(true),[failed,setFailed]=useState(false),[active,setActive]=useState(AppState.currentState==='active');
 useEffect(()=>{const listener=AppState.addEventListener('change',state=>setActive(state==='active'));return()=>listener.remove();},[]);
 useEffect(()=>{if(Platform.OS!=='android')return;const listener=BackHandler.addEventListener('hardwareBackPress',()=>{if(canGoBack.current){web.current?.goBack();return true;}return false;});return()=>listener.remove();},[]);
 function openExternal(url){
  const origin=externalHttpsOrigin(url);if(!origin||promptOpen.current)return;
  promptOpen.current=true;const done=()=>{promptOpen.current=false;};
  Alert.alert('Open in your browser?',origin,[{text:'Cancel',style:'cancel',onPress:done},{text:'Open',onPress:()=>{done();Linking.openURL(url).catch(()=>Alert.alert('Could not open link','Please try again.'));}}],{cancelable:true,onDismiss:done});
 }
 function navigate(request){if(isRelayNavigation(request.url))return true;openExternal(request.url);return false;}
 function retry(){setFailed(false);setLoading(true);web.current?.reload();}
 function refresh(){Alert.alert('Refresh Relay?','Unsaved edits will be lost. You may need to unlock again.',[{text:'Cancel',style:'cancel'},{text:'Refresh',onPress:retry}]);}
 return <SafeAreaProvider><SafeAreaView style={styles.screen} edges={['top','bottom']}><StatusBar style="dark"/>
  <View style={styles.header}><View style={styles.identity}><View style={styles.mark}><Text style={styles.markText}>r.</Text></View><Text style={styles.brand}>relay.</Text></View><View style={styles.actions}><Pressable accessibilityRole="button" accessibilityLabel="Open Relay in browser" onPress={()=>openExternal(RELAY_ORIGIN)} style={styles.button}><Text style={styles.buttonText}>Browser</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Refresh Relay" onPress={refresh} style={styles.button}><Text style={styles.buttonText}>Refresh</Text></Pressable></View></View>
  <View style={styles.content}>
   <WebView ref={web} source={{uri:RELAY_ORIGIN+'/'}} style={styles.web}
    originWhitelist={['*']} onShouldStartLoadWithRequest={navigate}
    onOpenWindow={({nativeEvent})=>openExternal(nativeEvent.targetUrl)}
    onNavigationStateChange={state=>{canGoBack.current=state.canGoBack;}}
    onLoadStart={()=>setLoading(true)} onLoad={()=>setFailed(false)} onLoadEnd={()=>setLoading(false)}
    onError={()=>{setFailed(true);setLoading(false);}}
    onHttpError={({nativeEvent})=>{if(isRelayNavigation(nativeEvent.url)&&new URL(nativeEvent.url).pathname==='/'){setFailed(true);setLoading(false);}}}
    onContentProcessDidTerminate={()=>{setFailed(true);setLoading(false);}}
    onRenderProcessGone={()=>{setFailed(true);setLoading(false);}}
    javaScriptEnabled domStorageEnabled thirdPartyCookiesEnabled={false} sharedCookiesEnabled={false}
    mixedContentMode="never" allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
    javaScriptCanOpenWindowsAutomatically={false} setSupportMultipleWindows webviewDebuggingEnabled={false}
    geolocationEnabled={false} mediaPlaybackRequiresUserAction cacheEnabled={false} cacheMode="LOAD_NO_CACHE"
    allowsLinkPreview={false} allowsBackForwardNavigationGestures={false} saveFormDataDisabled
    onFileDownload={()=>Alert.alert('Use Relay in your browser','Manage connection downloads and initial account setup in your browser. Downloads have not been validated in this app.')}
   />
   {loading&&!failed&&<View style={styles.loading} pointerEvents="none"><ActivityIndicator color="#2563eb"/><Text style={styles.muted}>Connecting to Relay…</Text></View>}
   {failed&&<View style={styles.overlay}><Text style={styles.heading}>Couldn’t reach Relay</Text><Text style={styles.description}>Check your connection, then try again. No task was marked as saved.</Text><Pressable accessibilityRole="button" onPress={retry} style={styles.primary}><Text style={styles.primaryText}>Try again</Text></Pressable></View>}
   {!active&&<View style={styles.overlay} accessibilityViewIsModal><View style={styles.mark}><Text style={styles.markText}>r.</Text></View><Text style={styles.heading}>Relay</Text><Text style={styles.muted}>Your workspace is hidden.</Text></View>}
  </View>
 </SafeAreaView></SafeAreaProvider>;
}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:'#f6f8fc'},header:{height:52,paddingHorizontal:14,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderBottomWidth:1,borderBottomColor:'#dce3ef',backgroundColor:'white'},identity:{flexDirection:'row',alignItems:'center',gap:7},mark:{width:30,height:30,borderRadius:9,backgroundColor:'#2563eb',alignItems:'center',justifyContent:'center'},markText:{color:'white',fontWeight:'700',fontSize:24,lineHeight:28},brand:{fontWeight:'700',fontSize:23,color:'#17314d'},actions:{flexDirection:'row',gap:4},button:{minHeight:44,minWidth:52,justifyContent:'center',alignItems:'center',paddingHorizontal:7},buttonText:{fontSize:12,color:'#2563eb'},content:{flex:1},web:{flex:1,backgroundColor:'#f6f8fc'},loading:{position:'absolute',top:12,alignSelf:'center',padding:12,borderRadius:10,backgroundColor:'white',flexDirection:'row',gap:8,alignItems:'center'},muted:{fontSize:12,color:'#60728d'},overlay:{...StyleSheet.absoluteFillObject,backgroundColor:'#f6f8fc',alignItems:'center',justifyContent:'center',padding:28,gap:14},heading:{fontSize:23,fontWeight:'600',color:'#17314d'},description:{fontSize:14,lineHeight:22,color:'#60728d',textAlign:'center',maxWidth:320},primary:{paddingHorizontal:22,paddingVertical:12,borderRadius:8,backgroundColor:'#2563eb'},primaryText:{fontWeight:'600',color:'white'}});
