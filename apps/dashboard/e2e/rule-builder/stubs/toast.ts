export function toast(t: any) { ((window as any).__rbToasts ??= []).push(t); }
