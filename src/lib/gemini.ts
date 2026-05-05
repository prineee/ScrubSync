import { GoogleGenAI, Type } from "@google/genai";

export interface ScrapAnalysis {
  type: string;
  weight: string;
  estimatedValue: number;
  description: string;
  confidence: number;
}

export async function analyzeScrapImage(base64Image: string): Promise<ScrapAnalysis> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("GEMINI_API_KEY is missing in the runtime environment!");
    throw new Error("Gemini API key is not configured. Please check your AI Studio secrets.");
  }

  const ai = new GoogleGenAI({ apiKey });
  console.log("Starting AI analysis with @google/genai...");
  
  const imageData = base64Image.split(',')[1] || base64Image;
  console.log(`[AI] Image data length: ${imageData.length} bytes`);
  
  const systemInstruction = `You are an expert scrap metal and material appraiser in India. 
Analyze the provided image and respond in JSON format.
Identify the type of scrap, estimate weight, and provide market value in INR.
IMPORTANT: Use HINDI (Devanagari script) for 'description' and 'type' fields.
The description should be technical yet easy for a local Indian seller to understand.`;

  const userPrompt = "Analyze this image for scrap material appraisal.";

  try {
    console.log("[AI] Requesting content generation from gemini-3-flash-preview...");
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [
        {
          role: "user",
          parts: [
            { text: userPrompt },
            {
              inlineData: {
                mimeType: "image/jpeg",
                data: imageData,
              },
            },
          ],
        },
      ],
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            type: { type: Type.STRING, description: "Type of scrap in Hindi" },
            weight: { type: Type.STRING, description: "Weight estimate in Hindi or English (e.g., 5-10 kg)" },
            estimatedValue: { type: Type.NUMBER, description: "Market value in INR" },
            description: { type: Type.STRING, description: "Brief technical description in Hindi" },
            confidence: { type: Type.NUMBER, description: "Confidence score between 0 and 1" },
          },
          required: ["type", "weight", "estimatedValue", "description", "confidence"],
        },
      },
    });

    if (!response.text) {
      console.error("Gemini Response Object:", response);
      throw new Error("Gemini returned an empty response text property");
    }

    // Clean up potential markdown wrapper if any
    let text = response.text.trim();
    if (text.startsWith("```json")) {
      text = text.replace(/^```json\n?/, "").replace(/\n?```$/, "");
    }
    
    console.log("Raw AI response text:", text);
    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch (parseErr) {
      console.warn("Direct JSON parsing failed, attempting to extract JSON from text...");
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error("Failed to parse AI response as JSON: " + text.slice(0, 100));
      }
    }
    
    // Ensure numeric values are actually numbers and all required fields exist
    const sanitized: ScrapAnalysis = {
      type: String(parsed.type || "Unknown"),
      weight: String(parsed.weight || "Unknown"),
      estimatedValue: Number(parsed.estimatedValue) || 0,
      description: String(parsed.description || "No description provided"),
      confidence: Number(parsed.confidence) || 0
    };

    console.log("AI analysis successful:", sanitized);
    return sanitized;
  } catch (e: any) {
    console.error("AI analysis error details:", e);
    
    const errorMessage = e.message || String(e);
    
    // Check for specific API key issues
    if (errorMessage.includes("API_KEY_INVALID") || errorMessage.includes("API key not valid")) {
      throw new Error("Invalid Gemini API Key. Please check your AI Studio secrets.");
    }
    
    if (errorMessage.includes("429") || errorMessage.includes("quota")) {
      throw new Error("AI Engine quota exceeded. Please try again in 1 minute.");
    }

    throw new Error(errorMessage || "Failed to call gemini api");
  }
}
