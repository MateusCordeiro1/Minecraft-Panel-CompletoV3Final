'use client';
import React, { useState, useEffect, useCallback, useRef, ChangeEvent } from 'react';

const FolderIcon = () => <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>;
const FileIcon = () => <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>;
const EditIcon = () => <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>;
const DeleteIcon = () => <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>;
const UploadIcon = () => <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>;
const NewFolderIcon = () => <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path><line x1="12" y1="11" x2="12" y2="17"></line><line x1="9" y1="14" x2="15" y2="14"></line></svg>;

interface FileItem {
  name: string;
  isDirectory: boolean;
  size: number;
  lastModified: string;
}

interface FileManagerProps {
  serverId: string | null;
}

const FileManager: React.FC<FileManagerProps> = ({ serverId }) => {
  const [currentPath, setCurrentPath] = useState('.');
  const [fileList, setFileList] = useState<FileItem[]>([]);
  const [editingFile, setEditingFile] = useState<FileItem | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState<'create-folder' | 'rename' | 'delete' | null>(null);
  const [modalTarget, setModalTarget] = useState<FileItem | null>(null);
  const [newName, setNewName] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleError = (message: string, duration = 5000) => {
    setError(message);
    setTimeout(() => setError(null), duration);
  };

  const fetchFiles = useCallback(async () => {
    if (!serverId) { setFileList([]); return; }
    setIsLoading(true);
    setError(null);
    try {
      const path = currentPath === '.' ? '' : currentPath;
      const response = await fetch(`/api/files/${serverId}/${path}`);
      if (!response.ok) { const data = await response.json(); throw new Error(data.message || 'Network response was not ok'); }
      setFileList(await response.json());
    } catch (err: any) {
      handleError(`Falha ao carregar arquivos: ${err.message}`);
      setFileList([]);
    } finally {
      setIsLoading(false);
    }
  }, [serverId, currentPath]);

  useEffect(() => { fetchFiles(); }, [fetchFiles]);
  useEffect(() => { if (serverId) setCurrentPath('.'); }, [serverId]);

  const handleFileClick = async (item: FileItem) => {
    if (item.isDirectory) {
      setCurrentPath(currentPath === '.' ? item.name : `${currentPath}/${item.name}`);
    } else {
      setIsLoading(true);
      setEditingFile(item);
      setFileContent('Carregando...');
      try {
        const path = currentPath === '.' ? item.name : `${currentPath}/${item.name}`;
        const response = await fetch(`/api/files/${serverId}/${path}`);
        if (!response.ok) { throw new Error('Falha ao carregar conteúdo do arquivo.'); }
        const content = await response.text();
        setFileContent(content);
      } catch (err: any) {
        handleError(err.message);
        setEditingFile(null);
      } finally {
        setIsLoading(false);
      }
    }
  };
  
  const handleSaveFile = async () => {
    if (!serverId || !editingFile) return;
    setIsLoading(true);
    try {
      const response = await fetch('/api/save-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          serverId,
          filePath: currentPath === '.' ? editingFile.name : `${currentPath}/${editingFile.name}`,
          content: fileContent
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Erro ao salvar arquivo.');
      handleError(data.message, 3000);
      setEditingFile(null); // Fecha o editor apos salvar
    } catch (err: any) {
        handleError(`Falha ao salvar o arquivo: ${err.message}`);
    } finally {
        setIsLoading(false);
    }
  };

  const handleCreateFolder = async () => {
    if (!serverId || !newName.trim()) return;
    try {
      const response = await fetch('/api/create-folder', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serverId, currentPath, folderName: newName.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Erro ao criar pasta.');
      closeModal();
      fetchFiles();
    } catch (err: any) { handleError(`Falha ao criar pasta: ${err.message}`); }
  };
  
  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    if (!serverId || !event.target.files?.length) return;
    setIsUploading(true); setError(null);
    const formData = new FormData();
    formData.append('serverId', serverId);
    formData.append('currentPath', currentPath);
    Array.from(event.target.files).forEach(file => formData.append('files', file));
    try {
      const response = await fetch('/api/upload', { method: 'POST', body: formData });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Erro no upload.');
      handleError(data.message || 'Arquivos enviados!', 3000);
      fetchFiles();
    } catch (err: any) { handleError(`Falha no upload: ${err.message}`);
    } finally {
      setIsUploading(false);
      if(fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDeleteItem = async () => {
    if (!serverId || !modalTarget) return;
    try {
        const response = await fetch('/api/delete-item', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ serverId, currentPath, itemName: modalTarget.name }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Erro ao deletar.');
        handleError(data.message, 3000);
        closeModal();
        fetchFiles();
    } catch (err: any) { handleError(`Falha ao deletar: ${err.message}`); }
  };

  const handleRenameItem = async () => {
    if (!serverId || !modalTarget || !newName.trim()) return;
    try {
        const response = await fetch('/api/rename-item', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ serverId, currentPath, oldName: modalTarget.name, newName: newName.trim() }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Erro ao renomear.');
        handleError(data.message, 3000);
        closeModal();
        fetchFiles();
    } catch (err: any) { handleError(`Falha ao renomear: ${err.message}`); }
  };

  const openModal = (type: 'create-folder' | 'rename' | 'delete', target: FileItem | null = null) => {
    setModal(type);
    setModalTarget(target);
    setNewName(target && type === 'rename' ? target.name : '');
  };

  const closeModal = () => {
    setModal(null);
    setModalTarget(null);
    setNewName('');
  };

  const renderModal = () => {
    if (!modal) return null;
    return (
      <div className="modal-backdrop">
        <div className="modal-content">
          {modal === 'create-folder' && (<><h3>Criar Nova Pasta</h3><input type="text" value={newName} onChange={e => setNewName(e.target.value)} placeholder="Nome da Pasta" className="input-dark" autoFocus onKeyDown={e => e.key === 'Enter' && handleCreateFolder()}/><div className="modal-actions"><button onClick={closeModal} className="btn">Cancelar</button><button onClick={handleCreateFolder} className="btn primary">Criar</button></div></>)}
          {modal === 'delete' && modalTarget && (<><h3>Confirmar Exclusão</h3><p>Tem certeza que deseja deletar <strong>{modalTarget.name}</strong>? Esta ação não pode ser desfeita.</p><div className="modal-actions"><button onClick={closeModal} className="btn">Cancelar</button><button onClick={handleDeleteItem} className="btn danger">Deletar</button></div></>)}
          {modal === 'rename' && modalTarget && (<><h3>Renomear Item</h3><input type="text" value={newName} onChange={e => setNewName(e.target.value)} placeholder="Novo Nome" className="input-dark" autoFocus onKeyDown={e => e.key === 'Enter' && handleRenameItem()}/><div className="modal-actions"><button onClick={closeModal} className="btn">Cancelar</button><button onClick={handleRenameItem} className="btn primary">Renomear</button></div></>)}
        </div>
      </div>
    );
  };

  if (editingFile) {
    return (
        <div className="panel">
            <div className="panel-header">
                <h3>Editando: {editingFile.name}</h3>
                <div className="quick">
                    <button onClick={() => setEditingFile(null)} className="btn">Voltar</button>
                    <button onClick={handleSaveFile} className="btn primary" disabled={isLoading}>{isLoading ? 'Salvando...' : 'Salvar'}</button>
                </div>
            </div>
            {error && <div className="error-chip">{error}</div>}
            <textarea 
                className="editor-textarea" 
                value={fileContent} 
                onChange={e => setFileContent(e.target.value)}
                disabled={isLoading}
            />
        </div>
    );
  }

  return (
    <div className="panel">
      {renderModal()}
      <div className="panel-header">
          <div className="panel-title"><FolderIcon/><div><h3>Gerenciador de Arquivos</h3><p className="path-display">{`/${serverId || ''}${currentPath === '.' ? '' : '/' + currentPath}`}</p></div></div>
           <div className="quick">
                <input type="file" multiple ref={fileInputRef} onChange={handleFileUpload} style={{ display: 'none' }} disabled={!serverId || isUploading} />
                <button className="btn" onClick={() => fileInputRef.current?.click()} disabled={!serverId || isUploading}>{isUploading ? 'Enviando...' : <><UploadIcon /> Upload</>}</button>
                <button className="btn" onClick={() => openModal('create-folder')} disabled={!serverId || isUploading}><NewFolderIcon/> Nova Pasta</button>
            </div>
      </div>
      {error && <div className="error-chip">{error}</div>}
      <div className="file-list"><table><thead><tr><th>Nome</th><th>Tamanho</th><th>Modificado em</th><th>Ações</th></tr></thead>
          <tbody>
            {currentPath !== '.' && (<tr className="clickable" onClick={() => setCurrentPath(currentPath.substring(0, currentPath.lastIndexOf('/')) || '.')}><td><div className="file-item-name"><FolderIcon/>..</div></td><td></td><td></td><td></td></tr>)}
            {isLoading && !isUploading ? (<tr><td colSpan={4} style={{textAlign: 'center'}}>Carregando...</td></tr>) : fileList.length === 0 && !error ? (<tr><td colSpan={4} style={{textAlign: 'center'}}>Pasta vazia.</td></tr>
            ) : (fileList.map(item => (<tr key={item.name}><td onClick={() => handleFileClick(item)} className="clickable"><div className="file-item-name">{item.isDirectory ? <FolderIcon /> : <FileIcon />}<span>{item.name}</span></div></td><td>{item.isDirectory ? '' : `${(item.size / 1024).toFixed(2)} KB`}</td><td>{new Date(item.lastModified).toLocaleString()}</td><td><div className="quick" style={{justifyContent: 'flex-end'}}><button className="btn small ghost" onClick={() => openModal('rename', item)}><EditIcon/></button><button className="btn small ghost danger" onClick={() => openModal('delete', item)}><DeleteIcon/></button></div></td></tr>)))}
          </tbody></table></div>
    </div>
  );
};

export default FileManager;
