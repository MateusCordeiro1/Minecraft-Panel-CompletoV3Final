
import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';

const SERVERS_DIRECTORY = path.join(process.cwd(), 'servers');

export async function POST(req: NextRequest) {
  try {
    const { serverId, filePath, content } = await req.json();

    if (!serverId || !filePath || content === undefined) {
      return NextResponse.json({ message: 'Parâmetros inválidos.' }, { status: 400 });
    }

    // Security check to prevent path traversal
    if (filePath.includes('..')) {
        return NextResponse.json({ message: 'Acesso negado.' }, { status: 403 });
    }

    const serverPath = path.join(SERVERS_DIRECTORY, serverId);
    const fullPath = path.join(serverPath, filePath);

    // Ensure the server directory exists
    try {
        await fs.access(serverPath);
    } catch (error) {
        return NextResponse.json({ message: 'Servidor não encontrado.' }, { status: 404 });
    }
    
    // Ensure the directory for the file exists
    const dirName = path.dirname(fullPath);
    await fs.mkdir(dirName, { recursive: true });

    await fs.writeFile(fullPath, content, 'utf8');

    return NextResponse.json({ message: 'Arquivo salvo com sucesso.' });
  } catch (error: any) {
    console.error('Error saving file:', error);
    return NextResponse.json({ message: error.message || 'Erro interno do servidor.' }, { status: 500 });
  }
}
