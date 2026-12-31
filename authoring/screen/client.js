window.__ModuleLoader__.load({
  id:"dsh-pulse",
  factory(require){
    const React=require("react"),h=React.createElement
    const namespace="pulse.screen"
    const keys=["off","share","control","full"]
    const dictionaries={
      zh:{title:"屏幕共享",heading:"真实桌面",about:"设置对当前配置的所有会话生效，重启后保留。开启后，允许的操作可直接执行，不逐次确认。截图按需获取。",
        off:"关闭",offNote:"默认。禁止真实桌面的截图与操作。",share:"仅共享",shareNote:"截取所有屏幕，或按标题截取一个窗口。",
        control:"共享 + 操控",controlNote:"允许截图、移动鼠标、点击、滚动和输入文本。",full:"完整接管",fullNote:"在共享和操控的基础上，可发送系统快捷键和组合键。",
        status:"当前模式",busy:"正在保存…",error:"设置未保存，请检查连接和配置写入权限。",loading:"正在读取设置…",readOnly:"当前配置不可写。",
        scope:"只想临时共享几扇窗口？保持这里关闭，改用 /pulse screen。",command:"查看状态：/dsh-screen　　关闭：/dsh-screen off"},
      en:{title:"Screen sharing",heading:"Real desktop",about:"Applies to all conversations in this profile and survives restart. Permitted actions run without individual prompts. Screenshots are on demand.",
        off:"Off",offNote:"Default. No desktop screenshots or input.",share:"Share only",shareNote:"Capture all displays or one window by title.",
        control:"Share and control",controlNote:"Allow screenshots, pointer input, scrolling, and text entry.",full:"Full control",fullNote:"Also send keyboard shortcuts and key combinations.",
        status:"Current mode",busy:"Saving…",error:"Not saved. Check your connection and configuration permissions.",loading:"Loading…",readOnly:"This configuration is read-only.",
        scope:"For a temporary selection of windows, leave this off and use /pulse screen.",command:"Check: /dsh-screen   ·   Turn off: /dsh-screen off"}
    }
    return {inject:["slots","locale","configForms"],apply(ctx){
      ctx.effect(()=>ctx.locale.register(namespace,dictionaries))
      const t=ctx.locale.bind(namespace),ns="pulse-local-loop"
      const form=ctx.configForms.get(ns)
      function ScreenSection(){
        const state=React.useSyncExternalStore(cb=>form.subscribe(cb),()=>form.getSnapshot())
        const [saving,setSaving]=React.useState(false),[failedAt,setFailedAt]=React.useState(null)
        const selected=state.value?.screenMode??"off",ready=state.status==="ready"
        async function change(value){
          if(saving||!ready||!state.writable||value===selected)return
          setSaving(true);setFailedAt(null)
          try{const ok=await form.set("screenMode",value);if(!ok||form.getSnapshot().value?.screenMode!==value)setFailedAt(form.getSnapshot().revision)}
          catch{setFailedAt(form.getSnapshot().revision)}finally{setSaving(false)}
        }
        const secondary={color:"var(--dsw-alias-label-secondary)",fontSize:13,lineHeight:1.65}
        return h("section",{style:{maxWidth:740,color:"var(--dsw-alias-label-primary)",padding:"4px 0 16px"}},
          h("h2",{style:{fontSize:17,margin:"0 0 10px"}},t("heading")),h("p",{style:secondary},t("about")),
          h("div",{role:"radiogroup","aria-label":t("title")},...keys.map(key=>h("label",{key,style:{display:"flex",alignItems:"center",gap:12,padding:"13px 0",cursor:ready&&state.writable?"pointer":"default",borderBottom:"1px solid var(--dsw-alias-border-l1)"}},
            h("input",{type:"radio",name:"pulse-screen-mode",value:key,checked:ready&&key===selected,disabled:!ready||!state.writable||saving,onChange:()=>change(key)}),
            h("span",null,h("strong",{style:{fontSize:14,fontWeight:550}},t(key)),h("div",{style:secondary},t(key+"Note")))))),
          h("p",{role:"status",style:{fontWeight:550}},saving?t("busy"):!ready?t("loading"):t("status")+": "+t(selected)+" ("+selected+")"),
          failedAt!==null&&failedAt===state.revision?h("p",{role:"alert"},t("error")):null,
          ready&&!state.writable?h("p",{style:secondary},t("readOnly")):null,h("p",{style:secondary},t("scope")),h("p",{style:secondary},t("command")))
      }
      // The standalone screen extension owns the same navigation row in existing profiles.
      ctx.effect(()=>ctx.configForms.whileServed([ns],()=>ctx.slots.inject("settings.section",()=>{
        const slot="settings.section",mirror=ctx.configForms.describe()
        let release,updating=false
        const sync=()=>{
          if(updating)return
          updating=true
          try{
            const owned=mirror.getSnapshot().view?.namespaces.some(item=>item.ns===ns&&item.autoGenerate===false)
            const standalone=!owned||ctx.slots.entries(slot).some(row=>row.options.id==="screen"||row.options.id==="screen-readonly")
            if(standalone&&release){release();release=undefined}
            else if(!standalone&&!release)release=ctx.slots.register({name:slot,id:"pulse-screen",order:24,label:()=>t("title")},ScreenSection)
          }finally{updating=false}
        }
        const unsub=ctx.slots.subscribe(slot,sync),changed=mirror.subscribe(sync);sync()
        return ()=>{changed();unsub();release?.()}
      })))
    }}
  }
})
