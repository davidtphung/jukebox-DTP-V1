/**
 * Essentia's WASM glue builds a few functions from strings, which needs 'unsafe-eval' and stops dead on any host
 * that forbids it. These do the same work as ordinary functions. The package itself is left as it is: this runs at
 * build time, and fails loudly if a new version of the package no longer matches.
 */
import type { Plugin } from 'vite';

const swaps: Record<string, string> = {
  createNamedFunction: `function createNamedFunction(name,body){return Object.defineProperty(function(){return body.apply(this,arguments)},"name",{value:makeLegalFunctionName(name)})}`,
  makeDynCaller: `function makeDynCaller(dynCall){return function(){var a=[rawFunction];for(var i=0;i<signature.length-1;++i)a.push(arguments[i]);return dynCall.apply(null,a)}}`,
  craftInvokerFunction: `function craftInvokerFunction(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc){
var argCount=argTypes.length;if(argCount<2){throwBindingError("argTypes array size mismatch! Must at least get return value and 'this' types!")}
var method=argTypes[1]!==null&&classType!==null,stack=false;
for(var i=1;i<argCount;++i){if(argTypes[i]!==null&&argTypes[i].destructorFunction===undefined){stack=true;break}}
var returns=argTypes[0].name!=="void",expected=argCount-2;
return Object.defineProperty(function(){
if(arguments.length!==expected){throwBindingError("function "+humanName+" called with "+arguments.length+" arguments, expected "+expected+" args!")}
var destructors=stack?[]:null,wired=[],call=[cppTargetFunc];
if(method){wired[1]=argTypes[1].toWireType(destructors,this);call.push(wired[1])}
for(var i=2;i<argCount;++i){wired[i]=argTypes[i].toWireType(destructors,arguments[i-2]);call.push(wired[i])}
var rv=cppInvokerFunc.apply(null,call);
if(stack){runDestructors(destructors)}else{for(var i=method?1:2;i<argCount;++i){if(argTypes[i].destructorFunction!==null){argTypes[i].destructorFunction(wired[i])}}}
if(returns){return argTypes[0].fromWireType(rv)}
},"name",{value:makeLegalFunctionName(humanName)})}`,
  __emval_get_method_caller: `function __emval_get_method_caller(argCount,argTypes){
var types=__emval_lookupTypes(argCount,argTypes),retType=types[0];
return __emval_addMethodCaller(function(handle,name,destructors,args){
var given=[],offset=0;
for(var i=1;i<argCount;++i){given.push(types[i].readValueFromPointer(args+offset));offset+=types[i].argPackAdvance}
var rv=handle[name].apply(handle,given);
for(var i=1;i<argCount;++i){if(types[i].deleteObject){types[i].deleteObject(given[i-1])}}
if(!retType.isVoid){return retType.toWireType(destructors,rv)}
})}`,
  craftEmvalAllocator: `function craftEmvalAllocator(argCount){return function(constructor,argTypes,args){
var given=[];for(var i=0;i<argCount;++i){var t=requireRegisteredType(Module["HEAP32"][(argTypes>>>2)+i],"parameter "+i);given.push(t.readValueFromPointer(args));args+=t.argPackAdvance}
return __emval_register(Reflect.construct(constructor,given))}}`,
};

export function closures(code: string): string {
  for (const [name, better] of Object.entries(swaps)) {
    const at = code.indexOf(`function ${name}(`);
    if (at < 0) throw new Error(`Essentia changed: ${name} is gone. Check scripts/closures.ts.`);
    let end = code.indexOf('{', at), depth = 0;
    // The strings inside these functions happen to have matching braces, so counting is enough.
    do { if (code[end] === '{') depth++; else if (code[end] === '}') depth--; end++; } while (depth && end < code.length);
    code = code.slice(0, at) + better + code.slice(end);
  }
  if (/new Function\(|new_\(Function/.test(code)) throw new Error('Essentia changed: something still builds functions from strings. Check scripts/closures.ts.');
  return code;
}

export const noEval = (): Plugin => ({
  name: 'essentia-without-eval',
  transform: (code, id) => (/essentia-wasm\.es\.js(\?|$)/.test(id) ? { code: closures(code), map: null } : undefined),
});
