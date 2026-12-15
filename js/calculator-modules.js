/* Reusable calculator feature modules. Keep course-specific rules in .rzgrade data. */
window.GradeCalculatorModules = {
    componentById(state, id) {
        for (const category of (state.categories || [])) {
            const component = category.components.find(item => item.id === id);
            if (component) return component;
        }
        return null;
    },
    cs138(state, insights) {
        if (state.modules?.courseCalculator !== 'cs138') return null;
        const get = id => this.componentById(state, id);
        const extra = id => {const comp=get(id);let value=Number(comp?.extraPoints)||0;if(comp?.extraMin!==undefined)value=Math.max(Number(comp.extraMin),value);if(comp?.extraMax!==undefined)value=Math.min(Number(comp.extraMax),value);return value;};
        const fraction = id => { const c = get(id); return c && c.score !== null && c.score !== '' ? Number(c.score) / (Number(c.max) || 1) : 0; };
        const examRows = ['le1','le2','le3'].map((id, order) => ({ id, order, pct: fraction(id), comp: get(id) }));
        const medicalMiss = examRows.find(row=>row.comp?.attendanceStatus==='absent-medical');
        const feScore = fraction('final_exam');
        const ranked = medicalMiss
            ? [...examRows.filter(row=>row!==medicalMiss).sort((a,b)=>b.pct-a.pct||a.order-b.order), {...medicalMiss,pct:feScore,substituted:true}]
            : [...examRows].sort((a,b) => (b.comp?.score == null ? 0 : b.pct) - (a.comp?.score == null ? 0 : a.pct) || a.order - b.order);
        const leWeights = [0.25, 0.20, 0.15];
        const lePoints = ranked.reduce((sum, row, index) => sum + row.pct * 100 * leWeights[index], 0);
        const casePoints = fraction('case_study') * 18;
        const notesPoints = fraction('class_notes') * 9;
        const potwRows = Array.from({length:12},(_,i)=>fraction(`potw${String(i+1).padStart(2,'0')}`));
        const potwPoints = potwRows.reduce((sum,pct)=>sum+pct*0.5,0);
        const potwAverage = potwRows.reduce((sum,pct)=>sum+pct,0) / potwRows.length * 100;
        const potwArcAverages = [0,1,2].map(arc => potwRows.slice(arc*4,arc*4+4).reduce((sum,pct)=>sum+pct,0)/4*100);
        const attendance = this.attendanceScore(state.modules.attendance || {});
        if (state.modules.attendance?.enabled === false) attendance.score = Number(get('attendance_score')?.score || 0);
        const pfg = lePoints + casePoints + notesPoints + potwPoints + attendance.score;
        const examL = ['le1','le2','le3'].map(extra);
        const potwL = extra('potw0');
        const minimumPotwAverage = Number(state.modules.potwPassingAverage ?? 60);
        const qualifyingExamL = potwArcAverages.map(average => average >= minimumPotwAverage);
        const countedExamL = examL.map((value,index) => qualifyingExamL[index] ? value : 0);
        const lifeline = countedExamL.reduce((sum,v)=>sum+v*20,0) + potwL;
        const exemptionLe = ranked.reduce((sum,row,index) => {
            const cappedL = row.substituted ? 0 : Math.max(0, Math.min(countedExamL[row.order], 0.75-row.pct));
            return sum + row.pct * 100 * leWeights[index] + cappedL * 20;
        },0);
        const allLongExamsTaken = examRows.every(row => row.comp?.score !== null && row.comp?.score !== '' && !row.comp?.attendanceStatus?.startsWith('absent'));
        const exemptionQualified = allLongExamsTaken && attendance.score >= 3 && exemptionLe >= 36;
        const route = state.routes?.find(item => item.id === state.activeRouteId);
        const tookFinal = !!route?.activeCategories?.includes('cs138_fe');
        const examX = tookFinal ? 0.75 * pfg + 0.25 * fraction('final_exam') * 100 : exemptionQualified ? pfg : 0.75 * pfg;
        const hasFinalExamScore = get('final_exam')?.score !== null && get('final_exam')?.score !== '';
        const finalExamExcused = get('final_exam')?.attendanceStatus === 'absent-medical' || get('final_exam')?.attendanceStatus === 'absent-excused';
        const solveFinal = (x, l) => {
            if (l <= 0) return { grade: x, scale: 0 };
            let low = x, high = x + l;
            for (let i=0; i<100; i++) {
                const mid = (low + high) / 2;
                const factor = 1 / (1 + Math.exp((mid - 84) / 4));
                if (mid < x + l * factor) low = mid; else high = mid;
            }
            const grade = (low + high) / 2;
            return { grade, scale: 1 / (1 + Math.exp((grade - 84) / 4)) };
        };
        const final = solveFinal(examX, lifeline);
        return { pfg, lePoints, casePoints, notesPoints, potwPoints, potwAverage, attendance, exemptionLe, exemptionQualified,
            lifeline, scale: final.scale, finalGrade: final.grade, preFinal: !tookFinal, tookFinal, hasFinalExamScore, finalExamExcused,
            rankNames: ranked.map(row=>row.id), potwArcAverages, qualifyingExamLifeline: qualifyingExamL };
    },
    attendanceScore(module = {}) {
        if (module.enabled === false) return { absences: 0, excused: 0, score: Number(module.startingScore ?? 7) };
        const records = module.records || [];
        const absences = records.reduce((n, item) => n + (item.absent ? (Number(item.count) || 1) : 0), 0);
        const excused = records.reduce((n, item) => n + (item.absent && item.excused ? (Number(item.count) || 1) : 0), 0);
        const freeAbsences = Number(module.freeAbsences ?? 1);
        const maxExcuses = Number(module.maxExcuses ?? 2);
        const lossPerAbsence = Number(module.lossPerAbsence ?? 1);
        const chargeable = Math.max(0, absences - freeAbsences - Math.min(excused, maxExcuses));
        return { absences, excused: Math.min(excused, maxExcuses), score: Number(module.startingScore ?? 7) - chargeable * lossPerAbsence };
    },
    outputValue(field, state, insights) {
        if (field.value !== undefined) return field.value;
        if (field.module === 'cs138') {
            const result = this.cs138(state, insights);
            if (!result) return '—';
            const values = { pfg: result.pfg, potwArcAverages:result.potwArcAverages.map(value=>`${value.toFixed(2)}%`).join(' / '), exemption: `${result.exemptionLe.toFixed(4)} ${result.exemptionQualified ? '— eligible' : '— not eligible'}`, lifeline: result.lifeline,
                factor: result.scale, finalGrade: result.preFinal ? result.finalGrade : result.finalExamExcused ? 'INC' : result.hasFinalExamScore ? result.finalGrade : 'Enter FE score',
                upGrade: result.finalExamExcused ? 'INC' : result.preFinal ? this.gradeFor(result.finalGrade,state.gradeScale) : result.hasFinalExamScore ? this.gradeFor(result.finalGrade,state.gradeScale) : '—' };
            return values[field.metric] ?? '—';
        }
        if (field.categoryId) {
            const cat = insights.categories.find(item => item.id === field.categoryId);
            if (cat) return field.metric === 'extra' ? cat.ePercent : field.metric === 'contribution' ? cat.finalContribution : cat.rPercent;
        }
        if (field.componentId) {
            for (const cat of (state.categories || [])) {
                const comp = cat.components.find(item => item.id === field.componentId);
                if (comp) {
                    if (field.componentId === 'potw0' && field.metric === 'lifelinePercent') return Number(comp.extraPoints || 0) / (Number(comp.max) || 2) * 100;
                    if (['le1','le2','le3','final_exam'].includes(field.componentId) && comp.attendanceStatus?.startsWith('absent')) {
                        if (field.componentId !== 'final_exam' && comp.attendanceStatus === 'absent-medical') return 'ABSENT/EXCUSED (Medical)';
                        if (field.componentId !== 'final_exam' && comp.attendanceStatus === 'absent-excused') return 'ABSENT/EXCUSED';
                        if (field.componentId !== 'final_exam' && comp.attendanceStatus === 'absent-unexcused') return 'ABSENT';
                        return comp.attendanceStatus === 'absent-unexcused' ? 'Absent (0%)' : comp.attendanceStatus === 'absent-medical' ? 'EXCUSED (Medical)' : 'EXCUSED';
                    }
                    if (field.metric === 'raw') return comp.score === null || comp.score === '' ? '—' : Number(comp.score);
                    return comp.score === null || comp.score === '' ? '—' : Number(comp.score) / (Number(comp.max) || 1) * 100;
                }
            }
        }
        if (field.module === 'attendance') {
            const result = this.attendanceScore(state.modules?.attendance || {});
            if (state.modules?.attendance?.enabled === false) result.score = Number(this.componentById(state,'attendance_score')?.score || 0);
            if (field.metric === 'absences') return state.modules?.attendance?.enabled === false ? 'Manual score entry' : `${result.absences} absences; ${result.excused} documented excuses`;
            return field.metric === 'excused' ? result.excused : result.score;
        }
        return '—';
    },
    gradeFor(value, scale) {
        const item = [...(scale || [])].sort((a,b)=>b.min-a.min).find(row=>value>=Number(row.min));
        return item?.grade ?? '—';
    },
    evaluateFormula(expression, variables) {
        const tokens = String(expression || '').match(/\s*(?:(\d+(?:\.\d*)?|\.\d+)|([A-Za-z_][A-Za-z0-9_]*)|(.))/g)?.map(token=>token.trim()).filter(Boolean) || [];
        let pos = 0;
        const peek = () => tokens[pos], take = () => tokens[pos++];
        const primary = () => {
            if (peek() === '+') { take(); return primary(); }
            if (peek() === '-') { take(); return -primary(); }
            if (peek() === '(') { take(); const v=add(); if(take()!==')') throw Error('Missing closing parenthesis'); return v; }
            const token=take(); if(token===undefined) throw Error('Expected a value');
            if (/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(token)) return Number(token);
            if (/^[A-Za-z_]/.test(token)) {
                if(peek()==='('){take();const args=[];if(peek()!==')'){do{args.push(add());if(peek()!==',')break;take();}while(true);}if(take()!==')')throw Error('Missing function parenthesis');if(!args.length)throw Error('Function needs a value');if(token.toLowerCase()==='min')return Math.min(...args);if(token.toLowerCase()==='max')return Math.max(...args);if(token.toLowerCase()==='avg')return args.reduce((a,b)=>a+b,0)/args.length;throw Error(`Unknown function: ${token}`);}
                if(!(token in variables))throw Error(`Unknown value: ${token}`);return Number(variables[token]);
            }
            throw Error(`Unexpected token: ${token}`);
        };
        const multiply=()=>{let v=primary();while(peek()==='*'||peek()==='/'){const op=take(),r=primary();v=op==='*'?v*r:v/r;}return v;};
        const add=()=>{let v=multiply();while(peek()==='+'||peek()==='-'){const op=take(),r=multiply();v=op==='+'?v+r:v-r;}return v;};
        if(!tokens.length)throw Error('Enter a formula');const result=add();if(pos!==tokens.length)throw Error(`Unexpected token: ${peek()}`);if(!Number.isFinite(result))throw Error('Formula result is not finite');return result;
    },
    formulaVariables(state, metrics) {
        const pct=id=>{const c=this.componentById(state,id);return c?.score!==null&&c?.score!==''?Number(c.score)/(Number(c.max)||1)*100:0;};
        return {PFG:metrics?.pfg||0,ATTENDANCE:metrics?.attendance?.score||0,LE1:pct('le1'),LE2:pct('le2'),LE3:pct('le3'),CASE_STUDY:pct('case_study'),CLASS_NOTES:pct('class_notes'),POTW_AVG:metrics?.potwAverage||0,FINAL_EXAM:pct('final_exam'),LIFELINE:metrics?.lifeline||0};
    },
    escape(value) {
        return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    },
    renderAttendance(state, editable) {
        const module = state.modules?.attendance;
        if (!module) return '';
        const rows = (module.records || []).map((row, index) => `
            <tr><td><input type="date" value="${this.escape(row.date || '')}" ${editable ? '' : 'disabled'} onchange="updateAttendance(${index}, 'date', this.value)"></td>
            <td><label><input type="checkbox" ${row.absent ? 'checked' : ''} ${editable ? '' : 'disabled'} onchange="updateAttendance(${index}, 'absent', this.checked)"> Absent</label></td>
            <td><label><input type="checkbox" ${row.excused ? 'checked' : ''} ${editable ? '' : 'disabled'} onchange="updateAttendance(${index}, 'excused', this.checked)" ${row.absent ? '' : 'disabled'}> Excused</label></td>
            <td><input type="number" min="1" value="${Number(row.count || 1)}" ${editable ? '' : 'disabled'} onchange="updateAttendance(${index}, 'count', Number(this.value))" style="width:55px"></td>
            <td>${editable ? `<button class="btn danger" onclick="removeAttendance(${index})" aria-label="Remove attendance entry">×</button>` : ''}</td></tr>`).join('');
        const result = this.attendanceScore(module);
        const manualScore=this.componentById(state,'attendance_score')?.score ?? '';
        return `<section class="card attendance-module"><div class="card-header"><h3>${this.escape(module.title || 'Attendance Log')}</h3>${editable && module.enabled!==false ? '<button class="btn text-btn" onclick="addAttendance()">+ Log class</button>' : ''}</div>${editable ? `<div class="attendance-settings"><label><input type="checkbox" ${module.enabled===false?'':'checked'} onchange="updateAttendanceSetting('enabled',this.checked)"> Use attendance log</label><label>Starting points <input type="number" step="0.1" value="${Number(module.startingScore ?? 7)}" onchange="updateAttendanceSetting('startingScore',Number(this.value))"></label><label>Free absences <input type="number" min="0" value="${Number(module.freeAbsences ?? 1)}" onchange="updateAttendanceSetting('freeAbsences',Number(this.value))"></label><label>Approved excuses <input type="number" min="0" value="${Number(module.maxExcuses ?? 2)}" onchange="updateAttendanceSetting('maxExcuses',Number(this.value))"></label><label>Points lost per chargeable absence <input type="number" step="0.1" value="${Number(module.lossPerAbsence ?? 1)}" onchange="updateAttendanceSetting('lossPerAbsence',Number(this.value))"></label></div>` : ''}<p class="text-muted">${module.enabled===false?`Manual attendance score: ${manualScore===''?'—':this.escape(manualScore)} / ${Number(module.startingScore ?? 7).toFixed(2)}`:`${result.absences} absences · ${result.excused} excused · Attendance score ${result.score.toFixed(2)} / ${Number(module.startingScore ?? 7).toFixed(2)}`}</p>${module.enabled===false?`${editable?`<label>Attendance score / ${Number(module.startingScore ?? 7)} <input type="number" step="0.01" value="${this.escape(manualScore)}" onchange="updateAttendanceManualScore(this.value)"></label>`:''}`:`<div style="overflow-x:auto"><table class="components-table"><thead><tr><th>Date</th><th>Status</th><th>Excuse approved</th><th>Count</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="text-muted">No attendance entries yet.</td></tr>'}</tbody></table></div>`}</section>`;
    }
};
