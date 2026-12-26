// Interactive smoke test. Only use on a test desktop with no Notepad already running.
using System;
using System.IO;
using System.Diagnostics;
using System.Threading;
using System.Runtime.InteropServices;
using System.Windows.Forms;

class Probe {
    [DllImport("user32.dll",EntryPoint="SendMessageW")]
    static extern IntPtr Undo(IntPtr h,int msg,IntPtr w,IntPtr l);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr h);
    static void Check(bool ok){ if(!ok)throw new InvalidOperationException(); }
    static void Refused(Action action){
        try{action();}catch(InvalidOperationException){return;}
        throw new Exception("Action not refused");
    }
    [STAThread] public static int Main(){
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        if(Process.GetProcessesByName("Notepad").Length>0){
            Console.WriteLine("Close existing Notepad windows before this test.");return 2;
        }
        string file="AITTCO-P07-"+Guid.NewGuid()+".txt";
        string path=Path.Combine(Path.GetTempPath(),file);
        using(File.Create(path)){}
        Process.Start(Path.Combine(Environment.SystemDirectory,"notepad.exe"),"\""+path+"\"");
        for(int i=0;i<100;i++){
            Thread.Sleep(200);
            if(WindowAgent.List().Exists(t=>t.Foreground() && Process.GetProcessById(t.pid).MainWindowTitle.Contains(file)))break;
        }
        Thread.Sleep(800);
        foreach(var p in Process.GetProcessesByName("Notepad")){
            if(!p.MainWindowTitle.Contains(file))continue;
            foreach(var t in WindowAgent.List()){
                if(t.window!=p.MainWindowHandle)continue;
                string entered="";
                try{
                    uint last=WindowAgent.Last();
                    t.Guard(last);
                    t.Observe();
                    Check(t.Matches(""));
                    t.Click(last);
                    foreach(char c in "艾特 P07"){
                        t.Type(last,c,entered);
                        entered+=c;
                        Thread.Sleep(70);
                    }
                    Check(t.Matches(entered));
                    Refused(()=>t.Type(last,'X',""));
                    Refused(()=>t.Type(last+1,'X',entered));
                    WindowAgent.pause=true;
                    Refused(()=>t.Type(last,'X',entered));
                    WindowAgent.pause=false;
                    using(var form=new Form()){
                        var box=new TextBox();
                        form.Controls.Add(box);
                        form.Show();
                        form.Activate();
                        box.Focus();
                        Application.DoEvents();
                        Check(box.Focused&&!t.Foreground());
                        Refused(()=>t.Type(last,'X',entered));
                        WindowAgent.stop=true;
                        Refused(()=>t.Type(last,'X',entered));
                        Application.DoEvents();
                        Check(box.Text==""&&t.Matches(entered));
                    }
                    Console.WriteLine("PASS blank, click, type, readback, stale, pause, focus loss and stop");
                }catch(Exception ex){
                    Console.WriteLine(ex.StackTrace);return 1;
                }
                p.Refresh();
                if(!p.MainWindowTitle.Contains(file)||!t.Matches(entered))return 1;
                Undo(t.edit,0x0304,IntPtr.Zero,IntPtr.Zero);
                Check(t.Matches(""));
                p.CloseMainWindow();
                if(new FileInfo(path).Length==0)File.Delete(path);
                return 0;
            }
        }
        Console.WriteLine("Isolated Notepad unavailable");return 1;
    }
}
