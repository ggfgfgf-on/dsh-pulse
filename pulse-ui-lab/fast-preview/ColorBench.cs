using System;
using System.IO;
using System.Diagnostics;
using System.Collections.Generic;
using System.Web.Script.Serialization;
sealed class ColorBench {
    static void Main(){
        var input=new BinaryReader(Console.OpenStandardInput());var clock=Stopwatch.StartNew();
        for(int k=0;k<3;k++){
            string[] colors=k==0?new[]{"red","blue","green"}:k==1?new[]{"blue","red"}:new[]{"red","green"};
            string[] shapes=Array.ConvertAll(colors,v=>v=="blue"?"square":"circle");
            int n=input.ReadInt32();if(n!=48)throw new InvalidDataException();
            var data=new byte[n][];var stamps=new double[n];
            for(int i=0;i<n;i++){stamps[i]=input.ReadDouble();data[i]=input.ReadBytes(480*288*4);}
            var records=new List<object>();
            for(int pass=0;pass<9;pass++){
                var watch=new FastColors(colors,shapes);
                for(int i=0;i<n;i++){
                    FastColors.Item[] rows;long begin=clock.ElapsedTicks;
                    string why=watch.Analyze(data[i],480,288,stamps[i],out rows);
                    double elapsed=(clock.ElapsedTicks-begin)*1000.0/Stopwatch.Frequency;
                    records.Add(new{pass,i,why,elapsed,rows});
                }
            }
            Console.WriteLine(new JavaScriptSerializer{MaxJsonLength=6000000}.Serialize(records));
        }
    }
}
