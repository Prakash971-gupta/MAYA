import os
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))

sessions: dict[str, list[types.Content]] = {}
MAX_HISTORY = 10  # Keep last 10 messages (5 turns) for fast responses

SYSTEM_INSTRUCTION = (
    "You are MAYA, an intelligent, concise, and helpful personal AI agent. "
    "Give clear, direct, and actionable responses."
)


def _prepare_history(user_message: str, session_id: str) -> list[types.Content]:
    if session_id not in sessions:
        sessions[session_id] = []

    history = sessions[session_id]
    history.append(
        types.Content(role="user", parts=[types.Part.from_text(text=user_message)])
    )
    # Trim old messages so API calls don't slow down over time
    if len(history) > MAX_HISTORY:
        sessions[session_id] = history[-MAX_HISTORY:]
    return sessions[session_id]


def ask_maya(user_message: str, session_id: str = "default_user") -> str:
    history = _prepare_history(user_message, session_id)

    response = client.models.generate_content(
        model="gemini-3.5-flash-lite",
        contents=history,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_INSTRUCTION,
            temperature=0.4,
        ),
    )

    reply = response.text or "I didn't receive a response."
    history.append(
        types.Content(role="model", parts=[types.Part.from_text(text=reply)])
    )
    return reply


def ask_maya_stream(user_message: str, session_id: str = "default_user"):
    """Streams the response chunk-by-chunk for instant first-word latency."""
    history = _prepare_history(user_message, session_id)
    full_reply = []

    response = client.models.generate_content_stream(
        model="gemini-3.5-flash-lite",
        contents=history,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_INSTRUCTION,
            temperature=0.4,
        ),
    )

    for chunk in response:
        if chunk.text:
            full_reply.append(chunk.text)
            yield chunk.text

    history.append(
        types.Content(
            role="model",
            parts=[types.Part.from_text(text="".join(full_reply))],
        )
    )


def analyze_image(image_bytes: bytes, mime_type: str, prompt: str) -> str:
    """Analyzes an uploaded image with a prompt."""
    response = client.models.generate_content(
        model="gemini-3.5-flash-lite",
        contents=[
            types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
            prompt,
        ],
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_INSTRUCTION,
            temperature=0.4,
        ),
    )
    return response.text or "I couldn't analyze that image."