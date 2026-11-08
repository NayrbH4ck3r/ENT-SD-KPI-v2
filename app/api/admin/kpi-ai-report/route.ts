import { NextResponse } from 'next/server';

type OverviewRow={month:string;employee:string;kpiGrade:number};
type ChatRequest={question?:string;kpiContext?:unknown;reportingPeriod?:string;overviewRows?:OverviewRow[]};

export async function POST(request:Request){
  try{
    const body=await request.json() as ChatRequest;
    if(body.question&&body.kpiContext){
      const question=body.question.trim().slice(0,2000);
      if(!question) return NextResponse.json({error:'Enter a KPI question first.'},{status:400});
      const apiKey=process.env.KPI_CHAT_GROQ_API_KEY;
      if(!apiKey) return NextResponse.json({error:'AI chat is not configured. Add KPI_CHAT_GROQ_API_KEY to enable Groq answers.'},{status:503});
      // Groq developer plans have a small token-per-minute budget. The browser
      // already sends a topic-filtered snapshot; this final cap avoids one chat
      // request consuming the whole minute's allowance.
      const snapshot=JSON.stringify(body.kpiContext).slice(0,12000);
      const prompt=`You are a precise Service Desk KPI analyst. Answer only from the dashboard data snapshot below.\n\nUser question: ${question}\n\nRules:\n- KPI grade: lower is better (1 is best, 5 is worst).\n- Use plain text that is easy to paste into a report.\n- Never invent causes, targets, people, dates, or values. If data is missing, say so.\n- For Knowledge Check questions, match published knowledge_exams to knowledge_check_attempts by exam_id. Anyone in team_members without an attempt for that published exam did not take it.\n- For an individual KPI ranking request, return only the requested period in uppercase followed by “ INDIVIDUAL RANKING”, a blank line, then each agent on its own line as: “1. AGENT NAME - 1.00”. Sort KPI grades from lowest to highest. Include exactly two decimal places. Do not include score percentages, explanations, markdown table syntax, or other headings.\n- For a summary report, use these headings exactly: EXECUTIVE SUMMARY, KEY FINDINGS, WATCHLIST, RECOMMENDED ACTIONS.\n\nDashboard data snapshot:\n${snapshot}`;
      const response=await fetch('https://api.groq.com/openai/v1/chat/completions',{
        method:'POST',
        headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},
        body:JSON.stringify({
          model:process.env.KPI_CHAT_GROQ_MODEL||'openai/gpt-oss-20b',
          temperature:0.1,
          max_tokens:1400,
          messages:[
            {role:'system',content:'You are a precise Service Desk KPI analyst. Ground every answer solely in the supplied dashboard data.'},
            {role:'user',content:prompt}
          ]
        })
      });
      const data=await response.json() as {choices?:{message?:{content?:string}}[];error?:{message?:string}};
      if(!response.ok) return NextResponse.json({error:data.error?.message||'Groq could not answer this question.'},{status:response.status});
      const answer=data.choices?.[0]?.message?.content?.trim();
      if(!answer) return NextResponse.json({error:'Groq returned an empty answer.'},{status:502});
      return NextResponse.json({answer});
    }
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
        model:process.env.GROQ_MODEL||'openai/gpt-oss-20b',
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
