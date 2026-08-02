import { NextResponse } from 'next/server';

type OverviewRow={month:string;employee:string;kpiGrade:number};

export async function POST(request:Request){
  try{
    const body=await request.json() as {reportingPeriod?:string;overviewRows?:OverviewRow[]};
    const overviewRows=Array.isArray(body.overviewRows)?body.overviewRows:[];
    if(!overviewRows.length) return NextResponse.json({error:'No Service Desk Agent overview data is available for this report.'},{status:400});

    const apiKey=process.env.GROQ_API_KEY;
    if(!apiKey) return NextResponse.json({error:'GROQ_API_KEY is not configured.'},{status:503});

    const overview=overviewRows.map(row=>({
      reporting_month:row.month,
      employee:row.employee,
      kpi_grade:Number(row.kpiGrade)
    }));
    const prompt=`Create a concise management committee (Mancom) report for the Service Desk Agent KPI Grade overview.

Reporting period: ${body.reportingPeriod||'Selected months'}
Data source: the KPI Grade overview below. Use only this data. Do not invent operational causes, targets, or employee facts.

KPI Grade scale: lower is better (1 is best, 5 is worst).

Write plain text, with these exact sections:
EXECUTIVE SUMMARY
TOP PERFORMERS
WATCHLIST
MANAGEMENT ACTIONS

For top performers and watchlist, name employees only when directly supported by the data. Where multiple months exist, identify trends only when an employee has more than one record. Keep it suitable for an executive Excel worksheet.

Overview data:
${JSON.stringify(overview)}`;

    const response=await fetch('https://api.groq.com/openai/v1/chat/completions',{
      method:'POST',
      headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},
      body:JSON.stringify({
        model:process.env.GROQ_MODEL||'llama-3.3-70b-versatile',
        temperature:0.2,
        messages:[
          {role:'system',content:'You are a precise Service Desk performance analyst. Ground every statement in the provided KPI Grade overview.'},
          {role:'user',content:prompt}
        ]
      })
    });
    const data=await response.json() as {choices?:{message?:{content?:string}}[];error?:{message?:string}};
    if(!response.ok) return NextResponse.json({error:data.error?.message||'Groq could not generate the report.'},{status:response.status});

    const report=data.choices?.[0]?.message?.content?.trim();
    if(!report) return NextResponse.json({error:'Groq returned an empty report.'},{status:502});
    return NextResponse.json({report});
  }catch{
    return NextResponse.json({error:'Unable to generate the AI Mancom report.'},{status:500});
  }
}
