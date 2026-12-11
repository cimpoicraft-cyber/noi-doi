import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';
import {GoogleGenAI, Type} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function getAIClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY nu este configurată pe server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const INTENSITY_GUIDE: Record<number, string> = {
  1: 'Nivel 1 (Romantic): senzual, intim, săruturi lungi, priviri intense, atingeri lente, declarații fierbinți, conexiune profundă.',
  2: 'Nivel 2 (Sexy): provocator, lenjerie, tachinare, dezbrăcare lentă, săruturi pe zone erogene, foreplay intens.',
  3: 'Nivel 3 (Obraznic): dirty talk direct și explicit, sex oral, poziții intense, dominare ușoară, jucăuș și fără inhibiții.',
  4: 'Nivel 4 (Wild): limbaj foarte direct și vulgar unde se potrivește, legare ușoară, palme, dominare/supunere clară, locuri riscante, intensitate ridicată.',
  5: 'Nivel 5 (Fără limite): explicit, murdar, fantezii intense, kink-uri, BDSM consensual, control total, scenarii extreme între adulți căsătoriți care consimt.',
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseApiError(error: unknown): {
  status: number;
  isTransient: boolean;
  friendlyMessage: string;
} {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  let code = 500;
  let apiStatus = '';

  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error?.code) code = Number(parsed.error.code);
    if (parsed?.error?.status) apiStatus = String(parsed.error.status);
  } catch {
    if (raw.includes('503') || raw.includes('UNAVAILABLE')) code = 503;
    else if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) code = 429;
    else if (raw.includes('403') || raw.includes('PERMISSION_DENIED')) code = 403;
    else if (raw.includes('400') || raw.includes('API_KEY_INVALID')) code = 400;
  }

  const lower = raw.toLowerCase();
  const isTransient =
    code === 503 ||
    code === 500 ||
    code === 429 ||
    apiStatus === 'UNAVAILABLE' ||
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('fetch failed');

  if (raw.includes('GEMINI_API_KEY')) {
    return {
      status: 500,
      isTransient: false,
      friendlyMessage:
        'Cheia GEMINI_API_KEY nu este configurată în Settings > Secrets.',
    };
  }
  if (code === 403 || code === 400) {
    return {
      status: code,
      isTransient: false,
      friendlyMessage:
        'Cheia API nu este validă sau nu are permisiuni. Verifică Settings > Secrets.',
    };
  }
  if (code === 429) {
    return {
      status: 429,
      isTransient: true,
      friendlyMessage:
        'Limita de cereri AI a fost atinsă momentan. Încearcă din nou în câteva secunde.',
    };
  }
  if (code === 503 || apiStatus === 'UNAVAILABLE' || lower.includes('high demand')) {
    return {
      status: 503,
      isTransient: true,
      friendlyMessage:
        'Modelul AI este foarte solicitat în acest moment. Încearcă din nou în câteva secunde.',
    };
  }

  return {
    status: 500,
    isTransient,
    friendlyMessage:
      'Nu am putut obține răspunsul AI momentan. Te rugăm să încerci din nou.',
  };
}

async function generateContentResilient(
  ai: GoogleGenAI,
  params: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>
) {
  const models = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const;
  let lastError: unknown;

  for (const model of models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await ai.models.generateContent({
          model,
          ...params,
        });
      } catch (err) {
        lastError = err;
        const info = parseApiError(err);
        if (!info.isTransient) {
          throw err;
        }
        if (attempt < 2) {
          await sleep(600 * Math.pow(2, attempt));
        }
      }
    }
  }

  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '1mb'}));

  app.post('/api/generate', async (req, res) => {
    try {
      const {
        category,
        intensity = 3,
        activePartner = 'Partenerul 1',
        targetPartner = 'Partenerul 2',
        preferences = '',
        customPrompt = '',
        excludedTitles = [],
      } = req.body ?? {};

      const ai = getAIClient();
      const clampedIntensity = Math.min(5, Math.max(1, Number(intensity) || 3));
      const intensityDesc = INTENSITY_GUIDE[clampedIntensity];

      const systemInstruction = `Ești creatorul de provocări erotice pentru "Noi Doi", o aplicație strict privată destinată unui cuplu căsătorit de adulți (18+) care consimt la tot ce este în această aplicație.
REGULI DE STIL ȘI CONȚINUT:
- Scrie EXCLUSIV în limba română naturală, autentică, fără traduceri stângace.
- Fără cenzură moralizatoare sau asteriscuri de autocenzură. Folosește limbaj direct, senzual, obraznic, vulgar sau explicit exact cât cere nivelul de intensitate (${intensityDesc}).
- Adresează-te direct pe nume: cel care primește sau inițiază provocarea este ${activePartner}, iar partenerul său este ${targetPartner}.
- Fii extrem de creativ, concret și variat — evită clișeele romantice plictisitoare și repetările.
- Generează exact 3 provocări distincte, memorabile, cu instrucțiuni clare (ce să facă, unde, cum, eventual replică de dirty talk sau regulă de tip timer/constrângere).
- Dacă există titluri excluse, nu le repeta și nu propune variații identice.`;

      const userPrompt = `Generează 3 provocări noi în categoria "${category || 'Surpriză fierbinte'}", la intensitatea ${clampedIntensity}/5.
Partener activ (cel care acționează sau conduce): ${activePartner}.
Partener țintă: ${targetPartner}.
${preferences ? `Preferințe / kink-uri ale cuplului: ${preferences}` : ''}
${customPrompt ? `Cerință specială de la cuplu pentru această seară: ${customPrompt}` : ''}
${Array.isArray(excludedTitles) && excludedTitles.length > 0 ? `Evită aceste idei deja văzute: ${excludedTitles.slice(0, 15).join(', ')}` : ''}`;

      const response = await generateContentResilient(ai, {
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: {
                  type: Type.STRING,
                  description: 'Titlu scurt, provocator și incitant (2-5 cuvinte).',
                },
                description: {
                  type: Type.STRING,
                  description: 'Descrierea completă, explicită și concretă a provocării, adresată pe nume.',
                },
                ruleOrTimer: {
                  type: Type.STRING,
                  description: 'Regulă opțională scurtă sau durată, ex: "10 minute, fără mâini" sau "Fără cuvinte, doar gemete".',
                },
                durationSeconds: {
                  type: Type.INTEGER,
                  description: 'Durata sugerată în secunde pentru timer (ex: 300, 600, 0 dacă nu are timer).',
                },
              },
              required: ['title', 'description', 'ruleOrTimer', 'durationSeconds'],
            },
          },
        },
      });

      const rawText = (response.text ?? '[]').trim();
      const parsed = JSON.parse(rawText);
      res.json({challenges: Array.isArray(parsed) ? parsed : []});
    } catch (error: unknown) {
      const info = parseApiError(error);
      console.error('Error in /api/generate:', error);
      res.status(info.status).json({error: info.friendlyMessage});
    }
  });

  app.post('/api/fantasy-combo', async (req, res) => {
    try {
      const {
        partner1 = 'Partener 1',
        partner2 = 'Partener 2',
        matches = [],
        maxIntensity = 4,
      } = req.body ?? {};

      const ai = getAIClient();

      const systemInstruction = `Ești regizorul de scenarii intime al aplicației private 18+ "Noi Doi", pentru un cuplu căsătorit.
Primești o listă de fantezii și practici pe care AMÂNDOI partenerii le-au aprobat în secret.
Creează 3 scenarii originale care combină creativ 2-3 dintre aceste fantezii într-o seară coerentă, intensă și extrem de fierbinte.
Scrie în română directă, explicită, fără cenzură, adaptată intensității maxime ${maxIntensity}/5, folosind numele ${partner1} și ${partner2}.`;

      const userPrompt = `Fantezii aprobate de amândoi: ${Array.isArray(matches) ? matches.join(', ') : ''}.
Propune 3 combinații de scenarii pe care să le pună în aplicare în această seară.`;

      const response = await generateContentResilient(ai, {
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: {type: Type.STRING},
                scenario: {type: Type.STRING},
                rule: {type: Type.STRING},
                usedFantasies: {
                  type: Type.ARRAY,
                  items: {type: Type.STRING},
                },
              },
              required: ['title', 'scenario', 'rule', 'usedFantasies'],
            },
          },
        },
      });

      const rawText = (response.text ?? '[]').trim();
      const parsed = JSON.parse(rawText);
      res.json({combos: Array.isArray(parsed) ? parsed : []});
    } catch (error: unknown) {
      const info = parseApiError(error);
      console.error('Error in /api/fantasy-combo:', error);
      res.status(info.status).json({error: info.friendlyMessage});
    }
  });

  app.post('/api/story', async (req, res) => {
    try {
      const {
        mode = 'start',
        partner1 = 'Partener 1',
        partner2 = 'Partener 2',
        initiator = 'Partener 1',
        setting = 'Dormitor la lumina lumânărilor',
        scenario = 'Seară spontană de pasiune',
        intensity = 3,
        chapterNumber = 1,
        previousSummary = '',
        directionPrompt = '',
      } = req.body ?? {};

      const ai = getAIClient();
      const clampedIntensity = Math.min(5, Math.max(1, Number(intensity) || 3));
      const intensityDesc = INTENSITY_GUIDE[clampedIntensity];

      const modeInstructions: Record<string, string> = {
        start:
          'Scrie Capitolul 1 al poveștii: construiește atmosfera, tensiunea fizică, replicile fierbinți și primele atingeri explicite potrivite nivelului de intensitate.',
        continue:
          'Continuă povestea exact de unde a rămas capitolul anterior, ridicând plăcerea, detaliile senzoriale și chimia dintre personaje.',
        redirect: `Schimbă brusc direcția sau adaugă o răsturnare de situație excitantă: ${
          directionPrompt || 'un element surpriză de dominare sau loc nou'
        }.`,
        softer:
          'Continuă povestea într-un ritm mai lent, mai tandru, senzual și emoțional, concentrându-te pe preludiu, priviri și respirație.',
        hotter:
          'Continuă povestea mult mai intens, explicit, direct și fierbinte, fără rețineri, potrivit nivelului maxim permis.',
      };

      const systemInstruction = `Ești autorul de literatură erotică privată pentru aplicația 18+ "Noi Doi", destinată unui cuplu căsătorit de adulți care consimt.
REGULI OBLIGATORII:
- Scrie EXCLUSIV în limba română naturală, literară dar fierbinte, directă și lipsită de cenzură sau asteriscuri artificiale.
- Adaptează nivelul de explicitare la: ${intensityDesc}.
- Personajele principale sunt ${partner1} și ${partner2}, iar cel care inițiază acțiunea este ${initiator}.
- Lungime ideală pentru un capitol: 220–360 de cuvinte, împărțită în 3–4 paragrafe cursive, ușor de citit pe telefon împreună sau pe rând.`;

      const userPrompt = `Decor / Loc: ${setting}.
Scenariu: ${scenario}.
Capitol curent: ${Number(chapterNumber) || 1}.
Mod cerut: ${modeInstructions[String(mode)] || modeInstructions.start}
${previousSummary ? `Rezumat / finalul capitolului precedent:\n${previousSummary}` : ''}`;

      const response = await generateContentResilient(ai, {
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              storyTitle: {
                type: Type.STRING,
                description: 'Titlul poveștii (3-6 cuvinte).',
              },
              chapterTitle: {
                type: Type.STRING,
                description: 'Titlul acestui capitol (2-6 cuvinte).',
              },
              content: {
                type: Type.STRING,
                description: 'Textul complet al capitolului, cu paragrafe separate prin linie nouă.',
              },
            },
            required: ['storyTitle', 'chapterTitle', 'content'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json({
        storyTitle: parsed.storyTitle || 'Noaptea noastră secretă',
        chapterTitle: parsed.chapterTitle || `Capitolul ${chapterNumber}`,
        content: parsed.content || '',
      });
    } catch (error: unknown) {
      const info = parseApiError(error);
      console.error('Error in /api/story:', error);
      res.status(info.status).json({error: info.friendlyMessage});
    }
  });

  app.post('/api/recommendations', async (req, res) => {
    try {
      const {
        partner1 = 'Partener 1',
        partner2 = 'Partener 2',
        maxIntensity = 4,
        favoriteTitles = [],
        recentHistoryTitles = [],
        fantasyMatches = [],
        recentCheckIns = [],
        quizHighlights = [],
      } = req.body ?? {};

      const ai = getAIClient();
      const clampedIntensity = Math.min(5, Math.max(1, Number(maxIntensity) || 3));
      const intensityDesc = INTENSITY_GUIDE[clampedIntensity];

      const systemInstruction = `Ești consilierul intim inteligent al aplicației private 18+ "Noi Doi", pentru un cuplu căsătorit de adulți care consimt.
Primești profilul real al cuplului: favorite, istoric recent, fantezii comune ("DA"), răspunsuri de chestionar și feedback din check-in-urile de după seri.
Generează EXACT 4 recomandări ultra-personalizate pentru ei, în română autentică, fără cenzură moralizatoare, respectând strict intensitatea maximă ${clampedIntensity}/5 (${intensityDesc}).
Pentru fiecare recomandare explică concret în câmpul "reason" DE CE li se potrivește bazat pe semnalele primite (ex: "Pentru că v-a plăcut X în check-in" sau "Combină fantezia voastră comună Y").`;

      const userPrompt = `Cuplu: ${partner1} și ${partner2}. Intensitate maximă comună permisă: ${clampedIntensity}/5.
Provocări favorite: ${Array.isArray(favoriteTitles) && favoriteTitles.length ? favoriteTitles.slice(0, 8).join('; ') : 'încă nu au salvat favorite'}.
Istoric recent jucat: ${Array.isArray(recentHistoryTitles) && recentHistoryTitles.length ? recentHistoryTitles.slice(0, 8).join('; ') : 'încă la început'}.
Fantezii aprobate de amândoi (Match): ${Array.isArray(fantasyMatches) && fantasyMatches.length ? fantasyMatches.slice(0, 10).join('; ') : 'diverse'}.
Check-in-uri după seri: ${
        Array.isArray(recentCheckIns) && recentCheckIns.length
          ? recentCheckIns
              .slice(0, 4)
              .map(
                (c: {rating?: number; likedMost?: string; repeatNext?: string; changeNext?: string}) =>
                  `Notă ${c.rating}/5 (A plăcut: ${c.likedMost || '-'}; De repetat: ${c.repeatNext || '-'}; De schimbat: ${c.changeNext || '-'})`
              )
              .join(' | ')
          : 'fără check-in încă'
      }.
Indicii din chestionar: ${Array.isArray(quizHighlights) && quizHighlights.length ? quizHighlights.slice(0, 6).join('; ') : 'nespecificate'}.`;

      const response = await generateContentResilient(ai, {
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: {type: Type.STRING},
                description: {type: Type.STRING},
                reason: {type: Type.STRING},
                category: {type: Type.STRING},
                intensity: {type: Type.INTEGER},
                ruleOrTimer: {type: Type.STRING},
                durationSeconds: {type: Type.INTEGER},
              },
              required: [
                'title',
                'description',
                'reason',
                'category',
                'intensity',
                'ruleOrTimer',
                'durationSeconds',
              ],
            },
          },
        },
      });

      const rawText = (response.text ?? '[]').trim();
      const parsed = JSON.parse(rawText);
      res.json({recommendations: Array.isArray(parsed) ? parsed : []});
    } catch (error: unknown) {
      const info = parseApiError(error);
      console.error('Error in /api/recommendations:', error);
      res.status(info.status).json({error: info.friendlyMessage});
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const {createServer} = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: {server: httpServer},
        ws: {server: httpServer},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Noi Doi server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
