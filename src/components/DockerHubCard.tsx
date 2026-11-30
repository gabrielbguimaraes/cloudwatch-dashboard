/**
 * DockerHubCard - Integracao Completa Docker Hub API v2
 *  - Autenticacao segura no BFF (Docker ID + Senha ou PAT dckr_pat_...)
 *  - Consulta rapida de repositorios publicos ou autenticados (privados + publicos)
 *  - Inspecao de tags, arquiteturas, copia de `docker pull` e exclusao de tags
 *  - Criacao e gestao de Personal Access Tokens (/v2/access-tokens)
 *  - Politica Visual: Material Design 3 Dark sobrio, ZERO emojis.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  Modal,
  ScrollView,
  ActivityIndicator,
  Switch,
  Platform,
  NativeModules,
  Share,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DockerLogo, CopyIcon, RefreshCwIcon, TrashIcon } from './common/AppIcons';
import {
  telemetryRepository,
  DockerHubRepositoryItem,
  DockerHubImageTag,
  DockerHubAccessToken,
} from '../services/telemetryRepository';
import { NEUTRAL_THEME } from '../theme/tokens';

const STORAGE_DOCKERHUB_USERNAME = '@cloudpocket:dockerhub_username';
const AVAILABLE_SCOPES = ['repo:read', 'repo:write', 'repo:admin', 'repo:public_read'];

interface DockerHubCardProps {
  compact?: boolean;
  onShowToast?: (msg: string) => void;
}

export const DockerHubCard: React.FC<DockerHubCardProps> = ({ compact = false, onShowToast }) => {
  const [connected, setConnected] = useState(false);
  const [connectedUser, setConnectedUser] = useState<string | null>(null);
  const [publicUsername, setPublicUsername] = useState('');
  const [activeTab, setActiveTab] = useState<'REPOS' | 'TOKENS'>('REPOS');

  const [repositories, setRepositories] = useState<DockerHubRepositoryItem[]>([]);
  const [tokens, setTokens] = useState<DockerHubAccessToken[]>([]);
  const [isLoadingRepos, setIsLoadingRepos] = useState(false);
  const [isLoadingTokens, setIsLoadingTokens] = useState(false);
  const [repoError, setRepoError] = useState<string | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);

  // Modal Conectar Conta
  const [isConnectOpen, setIsConnectOpen] = useState(false);
  const [loginUser, setLoginUser] = useState('');
  const [loginSecret, setLoginSecret] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  // Modal Novo Repositorio
  const [isCreateRepoOpen, setIsCreateRepoOpen] = useState(false);
  const [newRepoName, setNewRepoName] = useState('');
  const [newRepoDesc, setNewRepoDesc] = useState('');
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);
  const [isCreatingRepo, setIsCreatingRepo] = useState(false);

  // Modal Tags do Repositorio
  const [selectedRepo, setSelectedRepo] = useState<DockerHubRepositoryItem | null>(null);
  const [repoTags, setRepoTags] = useState<DockerHubImageTag[]>([]);
  const [isLoadingTags, setIsLoadingTags] = useState(false);
  const [deletingTagName, setDeletingTagName] = useState<string | null>(null);

  // Modal Nova Chave PAT
  const [isCreateTokenOpen, setIsCreateTokenOpen] = useState(false);
  const [newTokenLabel, setNewTokenLabel] = useState('');
  const [newTokenScopes, setNewTokenScopes] = useState<string[]>(['repo:read']);
  const [newTokenExpiryDays, setNewTokenExpiryDays] = useState('');
  const [isCreatingToken, setIsCreatingToken] = useState(false);
  const [createdTokenSecret, setCreatedTokenSecret] = useState<string | null>(null);

  const notify = useCallback(
    (msg: string) => {
      onShowToast?.(msg);
    },
    [onShowToast]
  );

  const copyToClipboard = async (text: string, label: string) => {
    try {
      const clipboard = (NativeModules as any)?.Clipboard;
      if (clipboard && typeof clipboard.setString === 'function') {
        clipboard.setString(text);
        notify(label);
        return;
      }
      await Share.share({ message: text });
    } catch {
      notify('Nao foi possivel copiar.');
    }
  };

  const loadRepositories = useCallback(
    async (targetUser?: string) => {
      const queryUser = (targetUser ?? publicUsername).trim();
      if (!queryUser && !connected) return;
      setIsLoadingRepos(true);
      setRepoError(null);
      try {
        const res = await telemetryRepository.getDockerHubRepositories(queryUser || undefined);
        if (res.ok) {
          setRepositories(res.repositories);
          if (queryUser) {
            await AsyncStorage.setItem(STORAGE_DOCKERHUB_USERNAME, queryUser).catch(() => {});
          }
        } else {
          setRepoError(res.error || 'Falha ao consultar repositorios.');
        }
      } finally {
        setIsLoadingRepos(false);
      }
    },
    [publicUsername, connected]
  );

  const loadTokens = useCallback(async () => {
    if (!connected) return;
    setIsLoadingTokens(true);
    setTokenError(null);
    try {
      const res = await telemetryRepository.getDockerHubAccessTokens();
      if (res.ok) {
        setTokens(res.tokens);
      } else {
        setTokenError(res.error || 'Nao foi possivel carregar chaves.');
      }
    } finally {
      setIsLoadingTokens(false);
    }
  }, [connected]);

  const bootstrapDockerHub = useCallback(async () => {
    const savedUser = (await AsyncStorage.getItem(STORAGE_DOCKERHUB_USERNAME).catch(() => '')) || '';
    if (savedUser) setPublicUsername(savedUser);

    const statusRes = await telemetryRepository.getDockerHubStatus();
    if (statusRes.ok && statusRes.data?.connected && statusRes.data.username) {
      setConnected(true);
      setConnectedUser(statusRes.data.username);
      setPublicUsername(statusRes.data.username);
      setIsLoadingRepos(true);
      const repoRes = await telemetryRepository.getDockerHubRepositories(statusRes.data.username);
      setIsLoadingRepos(false);
      if (repoRes.ok) setRepositories(repoRes.repositories);
    } else if (savedUser) {
      setIsLoadingRepos(true);
      const repoRes = await telemetryRepository.getDockerHubRepositories(savedUser);
      setIsLoadingRepos(false);
      if (repoRes.ok) setRepositories(repoRes.repositories);
    }
  }, []);

  useEffect(() => {
    bootstrapDockerHub();
  }, [bootstrapDockerHub]);

  const handleConnect = async () => {
    setConnectError(null);
    if (!loginUser.trim() || !loginSecret.trim()) {
      setConnectError('Informe Docker ID e senha ou PAT.');
      return;
    }
    setIsConnecting(true);
    const res = await telemetryRepository.connectDockerHub(loginUser.trim(), loginSecret.trim());
    setLoginSecret('');
    setIsConnecting(false);

    if (!res.ok) {
      setConnectError(res.error || 'Falha na autenticacao Docker Hub.');
      return;
    }

    const uname = res.username || loginUser.trim();
    setConnected(true);
    setConnectedUser(uname);
    setPublicUsername(uname);
    await AsyncStorage.setItem(STORAGE_DOCKERHUB_USERNAME, uname).catch(() => {});
    setIsConnectOpen(false);
    notify(`Docker Hub @${uname} conectado`);
    loadRepositories(uname);
  };

  const handleDisconnect = async () => {
    await telemetryRepository.disconnectDockerHub();
    setConnected(false);
    setConnectedUser(null);
    setTokens([]);
    notify('Conta Docker Hub desconectada');
  };

  const handleOpenRepoTags = async (repo: DockerHubRepositoryItem) => {
    setSelectedRepo(repo);
    setRepoTags([]);
    setIsLoadingTags(true);
    const res = await telemetryRepository.getDockerHubTags(repo.namespace, repo.name);
    setIsLoadingTags(false);
    if (res.ok) {
      setRepoTags(res.tags);
    } else {
      notify(res.error || 'Falha ao carregar tags.');
    }
  };

  const handleDeleteTag = async (tagName: string) => {
    if (!selectedRepo) return;
    setDeletingTagName(tagName);
    const res = await telemetryRepository.deleteDockerHubTag(
      selectedRepo.namespace,
      selectedRepo.name,
      tagName
    );
    setDeletingTagName(null);
    if (res.ok) {
      setRepoTags((prev) => prev.filter((t) => t.name !== tagName));
      notify(`Tag ${tagName} removida`);
    } else {
      notify(res.error || 'Nao foi possivel remover tag.');
    }
  };

  const handleCreateRepository = async () => {
    if (!newRepoName.trim()) {
      notify('Informe o nome do repositorio.');
      return;
    }
    setIsCreatingRepo(true);
    const res = await telemetryRepository.createDockerHubRepository({
      name: newRepoName.trim(),
      description: newRepoDesc.trim(),
      isPrivate: newRepoPrivate,
    });
    setIsCreatingRepo(false);
    if (res.ok && res.repository) {
      setRepositories((prev) => [res.repository!, ...prev]);
      setIsCreateRepoOpen(false);
      setNewRepoName('');
      setNewRepoDesc('');
      notify(`Repositorio ${res.repository.name} criado`);
    } else {
      notify(res.error || 'Falha ao criar repositorio.');
    }
  };

  const toggleScope = (scope: string) => {
    setNewTokenScopes((prev) =>
      prev.includes(scope)
        ? prev.length > 1
          ? prev.filter((s) => s !== scope)
          : prev
        : [...prev, scope]
    );
  };

  const handleCreateAccessToken = async () => {
    if (!newTokenLabel.trim()) {
      notify('Informe um nome para a chave.');
      return;
    }
    let expiresAt: string | undefined;
    const days = parseInt(newTokenExpiryDays.trim(), 10);
    if (!Number.isNaN(days) && days > 0) {
      expiresAt = new Date(Date.now() + days * 86400 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    }

    setIsCreatingToken(true);
    const res = await telemetryRepository.createDockerHubAccessToken({
      tokenLabel: newTokenLabel.trim(),
      scopes: newTokenScopes,
      expiresAt,
    });
    setIsCreatingToken(false);

    if (res.ok && res.token) {
      setCreatedTokenSecret(res.token.token || null);
      setNewTokenLabel('');
      setNewTokenExpiryDays('');
      notify('Chave PAT criada no Docker Hub');
      loadTokens();
    } else {
      notify(res.error || 'Falha ao criar chave.');
    }
  };

  const handleToggleTokenActive = async (tok: DockerHubAccessToken) => {
    const res = await telemetryRepository.updateDockerHubAccessToken(tok.uuid, {
      isActive: !tok.isActive,
    });
    if (res.ok) {
      setTokens((prev) =>
        prev.map((item) => (item.uuid === tok.uuid ? { ...item, isActive: !tok.isActive } : item))
      );
      notify(`Chave ${!tok.isActive ? 'ativada' : 'pausada'}`);
    } else {
      notify(res.error || 'Falha ao atualizar chave.');
    }
  };

  const handleDeleteToken = async (uuid: string) => {
    const res = await telemetryRepository.deleteDockerHubAccessToken(uuid);
    if (res.ok) {
      setTokens((prev) => prev.filter((t) => t.uuid !== uuid));
      notify('Chave revogada no Docker Hub');
    } else {
      notify(res.error || 'Falha ao revogar chave.');
    }
  };

  const formatDate = (iso?: string | null) => {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('pt-BR');
  };

  const formatSizeMb = (bytes: number) => {
    if (!bytes) return '0 MB';
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const visibleRepos = compact ? repositories.slice(0, 5) : repositories;

  return (
    <View style={styles.card}>
      {/* Cabecalho */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <DockerLogo size={28} />
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Docker Hub</Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {connected && connectedUser ? `@${connectedUser}` : 'Imagens e chaves de acesso'}
            </Text>
          </View>
        </View>

        {connected ? (
          <View style={styles.headerActions}>
            <View style={styles.connectedBadge}>
              <Text style={styles.connectedBadgeText}>CONECTADO</Text>
            </View>
            <TouchableOpacity style={styles.smallOutlineBtn} onPress={handleDisconnect}>
              <Text style={styles.smallOutlineText}>Sair</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            style={styles.connectBtn}
            onPress={() => {
              setConnectError(null);
              setLoginUser(publicUsername);
              setIsConnectOpen(true);
            }}
            activeOpacity={0.85}
          >
            <Text style={styles.connectBtnText}>Conectar conta</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Abas Repositorios / Chaves */}
      <View style={styles.tabsRow}>
        <TouchableOpacity
          style={[styles.tabPill, activeTab === 'REPOS' && styles.tabPillActive]}
          onPress={() => setActiveTab('REPOS')}
        >
          <Text style={[styles.tabPillText, activeTab === 'REPOS' && styles.tabPillTextActive]}>
            Repositorios ({repositories.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabPill, activeTab === 'TOKENS' && styles.tabPillActive]}
          onPress={() => {
            setActiveTab('TOKENS');
            if (connected) loadTokens();
          }}
        >
          <Text style={[styles.tabPillText, activeTab === 'TOKENS' && styles.tabPillTextActive]}>
            Chaves PAT ({tokens.length})
          </Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'REPOS' ? (
        <View>
          {/* Busca por namespace/usuario */}
          <View style={styles.searchRow}>
            <TextInput
              style={styles.searchInput}
              value={publicUsername}
              onChangeText={setPublicUsername}
              placeholder="usuario Docker Hub (ex: gabguimaraes)"
              placeholderTextColor="#64748B"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TouchableOpacity
              style={styles.searchBtn}
              onPress={() => loadRepositories(publicUsername)}
              disabled={isLoadingRepos}
            >
              {isLoadingRepos ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <RefreshCwIcon size={14} color="#FFFFFF" />
              )}
            </TouchableOpacity>
            {connected && (
              <TouchableOpacity
                style={styles.newRepoBtn}
                onPress={() => setIsCreateRepoOpen(true)}
              >
                <Text style={styles.newRepoBtnText}>+ Novo</Text>
              </TouchableOpacity>
            )}
          </View>

          {repoError && <Text style={styles.errorText}>{repoError}</Text>}

          {isLoadingRepos && repositories.length === 0 ? (
            <View style={styles.emptyBox}>
              <ActivityIndicator size="small" color="#38BDF8" />
            </View>
          ) : visibleRepos.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>
                Informe um usuario ou conecte sua conta Docker Hub.
              </Text>
            </View>
          ) : (
            <View style={styles.list}>
              {visibleRepos.map((repo) => (
                <TouchableOpacity
                  key={`${repo.namespace}/${repo.name}`}
                  style={styles.repoRow}
                  onPress={() => handleOpenRepoTags(repo)}
                  activeOpacity={0.78}
                >
                  <View style={styles.repoTopRow}>
                    <Text style={styles.repoName} numberOfLines={1}>
                      {repo.namespace}/{repo.name}
                    </Text>
                    <View style={repo.isPrivate ? styles.privBadge : styles.pubBadge}>
                      <Text
                        style={[
                          styles.visText,
                          { color: repo.isPrivate ? '#FCD34D' : '#93C5FD' },
                        ]}
                      >
                        {repo.isPrivate ? 'PRIVADO' : 'PUBLICO'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.repoMetaRow}>
                    <Text style={styles.repoMetaText}>{repo.pullCount} pulls</Text>
                    <Text style={styles.repoMetaText}>{repo.starCount} stars</Text>
                    <Text style={styles.repoMetaText}>Atualizado: {formatDate(repo.lastUpdated)}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
      ) : (
        <View>
          {!connected ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>
                Conecte sua conta Docker Hub com senha para visualizar e criar chaves PAT.
              </Text>
            </View>
          ) : (
            <>
              <View style={styles.tokenHeaderActions}>
                <TouchableOpacity
                  style={styles.newTokenBtn}
                  onPress={() => {
                    setCreatedTokenSecret(null);
                    setIsCreateTokenOpen(true);
                  }}
                >
                  <Text style={styles.newTokenBtnText}>+ Nova Chave PAT</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.smallOutlineBtn} onPress={loadTokens}>
                  <RefreshCwIcon size={13} color="#93C5FD" />
                </TouchableOpacity>
              </View>

              {tokenError && <Text style={styles.errorText}>{tokenError}</Text>}

              {isLoadingTokens ? (
                <View style={styles.emptyBox}>
                  <ActivityIndicator size="small" color="#38BDF8" />
                </View>
              ) : tokens.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>Nenhuma chave encontrada ou listada.</Text>
                </View>
              ) : (
                <View style={styles.list}>
                  {tokens.map((tok) => (
                    <View key={tok.uuid} style={styles.repoRow}>
                      <View style={styles.repoTopRow}>
                        <Text style={styles.repoName} numberOfLines={1}>
                          {tok.tokenLabel}
                        </Text>
                        <View style={tok.isActive ? styles.pubBadge : styles.privBadge}>
                          <Text
                            style={[
                              styles.visText,
                              { color: tok.isActive ? '#86EFAC' : '#FCA5A5' },
                            ]}
                          >
                            {tok.isActive ? 'ATIVA' : 'PAUSADA'}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.repoMetaText} numberOfLines={1}>
                        Escopos: {tok.scopes.join(', ') || '-'}
                      </Text>

                      <View style={styles.tokenActionsRow}>
                        <Text style={styles.repoMetaText}>
                          Uso: {formatDate(tok.lastUsed || tok.createdAt)}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <TouchableOpacity
                            style={styles.smallOutlineBtn}
                            onPress={() => handleToggleTokenActive(tok)}
                          >
                            <Text style={styles.smallOutlineText}>
                              {tok.isActive ? 'Pausar' : 'Ativar'}
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.dangerSmallBtn}
                            onPress={() => handleDeleteToken(tok.uuid)}
                          >
                            <TrashIcon size={13} color="#FCA5A5" />
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
        </View>
      )}

      {/* Modal Conectar Docker Hub */}
      <Modal
        visible={isConnectOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsConnectOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Conectar Docker Hub</Text>
            <Text style={styles.modalSub}>
              Use seu Docker ID com senha (para repositorios e chaves PAT) ou com Token PAT (dckr_pat_...).
            </Text>

            <Text style={styles.inputLabel}>DOCKER ID</Text>
            <TextInput
              style={styles.modalInput}
              value={loginUser}
              onChangeText={setLoginUser}
              placeholder="seu_usuario"
              placeholderTextColor="#64748B"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <Text style={styles.inputLabel}>SENHA OU PAT</Text>
            <TextInput
              style={styles.modalInput}
              value={loginSecret}
              onChangeText={setLoginSecret}
              placeholder="dckr_pat_... ou senha"
              placeholderTextColor="#64748B"
              secureTextEntry
              autoCapitalize="none"
            />

            {connectError && <Text style={styles.errorText}>{connectError}</Text>}

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsConnectOpen(false)}
              >
                <Text style={styles.modalCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalPrimaryBtn}
                onPress={handleConnect}
                disabled={isConnecting}
              >
                {isConnecting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalPrimaryText}>Conectar</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Novo Repositorio */}
      <Modal
        visible={isCreateRepoOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsCreateRepoOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Novo repositorio</Text>

            <Text style={styles.inputLabel}>NOME DO REPOSITORIO</Text>
            <TextInput
              style={styles.modalInput}
              value={newRepoName}
              onChangeText={setNewRepoName}
              placeholder="meu-servico-api"
              placeholderTextColor="#64748B"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <Text style={styles.inputLabel}>DESCRICAO (OPCIONAL)</Text>
            <TextInput
              style={styles.modalInput}
              value={newRepoDesc}
              onChangeText={setNewRepoDesc}
              placeholder="Imagem de producao"
              placeholderTextColor="#64748B"
            />

            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>Repositorio privado</Text>
              <Switch
                value={newRepoPrivate}
                onValueChange={setNewRepoPrivate}
                trackColor={{ false: '#2A303C', true: '#1D4ED8' }}
                thumbColor={newRepoPrivate ? '#93C5FD' : '#9CA3AF'}
              />
            </View>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsCreateRepoOpen(false)}
              >
                <Text style={styles.modalCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalPrimaryBtn}
                onPress={handleCreateRepository}
                disabled={isCreatingRepo}
              >
                {isCreatingRepo ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalPrimaryText}>Criar</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Tags do Repositorio */}
      <Modal
        visible={Boolean(selectedRepo)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedRepo(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {selectedRepo ? `${selectedRepo.namespace}/${selectedRepo.name}` : 'Tags'}
            </Text>

            <ScrollView style={{ maxHeight: 340 }}>
              {isLoadingTags ? (
                <View style={styles.emptyBox}>
                  <ActivityIndicator size="small" color="#38BDF8" />
                </View>
              ) : repoTags.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>Nenhuma tag encontrada.</Text>
                </View>
              ) : (
                repoTags.map((t) => {
                  const pullCmd = `docker pull ${selectedRepo?.namespace}/${selectedRepo?.name}:${t.name}`;
                  const archs = t.images.map((i) => i.architecture).filter(Boolean).join(', ');
                  return (
                    <View key={t.name} style={styles.tagItem}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.tagName}>:{t.name}</Text>
                        <Text style={styles.repoMetaText}>
                          {formatSizeMb(t.fullSize)} • {archs || 'linux'} • {formatDate(t.lastUpdated)}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.smallOutlineBtn}
                        onPress={() => copyToClipboard(pullCmd, 'Comando docker pull copiado')}
                      >
                        <CopyIcon size={12} color="#93C5FD" />
                      </TouchableOpacity>
                      {connected && (
                        <TouchableOpacity
                          style={styles.dangerSmallBtn}
                          disabled={deletingTagName === t.name}
                          onPress={() => handleDeleteTag(t.name)}
                        >
                          {deletingTagName === t.name ? (
                            <ActivityIndicator size="small" color="#FCA5A5" />
                          ) : (
                            <TrashIcon size={12} color="#FCA5A5" />
                          )}
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                })
              )}
            </ScrollView>

            <TouchableOpacity
              style={[styles.modalCancelBtn, { marginTop: 12 }]}
              onPress={() => setSelectedRepo(null)}
            >
              <Text style={styles.modalCancelText}>Fechar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Modal Criar Chave PAT */}
      <Modal
        visible={isCreateTokenOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsCreateTokenOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {createdTokenSecret ? 'Chave criada' : 'Nova Chave PAT'}
            </Text>

            {createdTokenSecret ? (
              <>
                <Text style={styles.modalSub}>
                  Copie sua chave agora. Por seguranca, o Docker Hub nao exibira este segredo novamente.
                </Text>
                <View style={styles.secretDisplay}>
                  <Text selectable style={styles.secretText}>
                    {createdTokenSecret}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.modalPrimaryBtn}
                  onPress={() => copyToClipboard(createdTokenSecret, 'Chave PAT copiada')}
                >
                  <Text style={styles.modalPrimaryText}>Copiar chave</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalCancelBtn, { marginTop: 10 }]}
                  onPress={() => {
                    setCreatedTokenSecret(null);
                    setIsCreateTokenOpen(false);
                  }}
                >
                  <Text style={styles.modalCancelText}>Concluir</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={styles.inputLabel}>ROTULO DA CHAVE</Text>
                <TextInput
                  style={styles.modalInput}
                  value={newTokenLabel}
                  onChangeText={setNewTokenLabel}
                  placeholder="ci-deploy-cloudpocket"
                  placeholderTextColor="#64748B"
                />

                <Text style={styles.inputLabel}>ESCOPOS</Text>
                <View style={styles.scopesWrap}>
                  {AVAILABLE_SCOPES.map((sc) => {
                    const active = newTokenScopes.includes(sc);
                    return (
                      <TouchableOpacity
                        key={sc}
                        style={[styles.scopeChip, active && styles.scopeChipActive]}
                        onPress={() => toggleScope(sc)}
                      >
                        <Text style={[styles.scopeChipText, active && styles.scopeChipTextActive]}>
                          {sc}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={styles.inputLabel}>EXPIRACAO EM DIAS (OPCIONAL)</Text>
                <TextInput
                  style={styles.modalInput}
                  value={newTokenExpiryDays}
                  onChangeText={setNewTokenExpiryDays}
                  placeholder="90"
                  placeholderTextColor="#64748B"
                  keyboardType="number-pad"
                />

                <View style={styles.modalFooter}>
                  <TouchableOpacity
                    style={styles.modalCancelBtn}
                    onPress={() => setIsCreateTokenOpen(false)}
                  >
                    <Text style={styles.modalCancelText}>Cancelar</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.modalPrimaryBtn}
                    onPress={handleCreateAccessToken}
                    disabled={isCreatingToken}
                  >
                    {isCreatingToken ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.modalPrimaryText}>Gerar chave</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: NEUTRAL_THEME.surfaceCard,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: NEUTRAL_THEME.borderDefault,
    padding: 16,
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  title: {
    color: '#F1F5F9',
    fontSize: 14,
    fontWeight: '700',
  },
  subtitle: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  connectedBadge: {
    backgroundColor: 'rgba(36, 150, 237, 0.16)',
    borderWidth: 1,
    borderColor: '#2496ED',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  connectedBadgeText: {
    color: '#93C5FD',
    fontSize: 9,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  connectBtn: {
    backgroundColor: '#2496ED',
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  connectBtnText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  tabsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  tabPill: {
    flex: 1,
    backgroundColor: '#12161E',
    borderWidth: 1,
    borderColor: '#242B37',
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  tabPillActive: {
    backgroundColor: '#172334',
    borderColor: '#2496ED',
  },
  tabPillText: {
    color: '#94A3B8',
    fontSize: 11.5,
    fontWeight: '700',
  },
  tabPillTextActive: {
    color: '#E2E8F0',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    backgroundColor: '#0F131A',
    borderWidth: 1,
    borderColor: '#242B37',
    borderRadius: 8,
    color: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  searchBtn: {
    backgroundColor: '#1D4ED8',
    borderRadius: 8,
    padding: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newRepoBtn: {
    backgroundColor: '#172030',
    borderWidth: 1,
    borderColor: '#2496ED',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  newRepoBtnText: {
    color: '#93C5FD',
    fontSize: 11.5,
    fontWeight: '700',
  },
  list: {
    gap: 8,
  },
  repoRow: {
    backgroundColor: '#12161E',
    borderWidth: 1,
    borderColor: '#242B37',
    borderRadius: 9,
    padding: 11,
    gap: 5,
  },
  repoTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  repoName: {
    flex: 1,
    color: '#F1F5F9',
    fontSize: 12.5,
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  privBadge: {
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  pubBadge: {
    backgroundColor: 'rgba(36, 150, 237, 0.14)',
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  visText: {
    fontSize: 9,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  repoMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  repoMetaText: {
    color: '#94A3B8',
    fontSize: 11,
  },
  tokenHeaderActions: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  newTokenBtn: {
    flex: 1,
    backgroundColor: '#1D4ED8',
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: 'center',
  },
  newTokenBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  tokenActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  smallOutlineBtn: {
    backgroundColor: '#18202C',
    borderWidth: 1,
    borderColor: '#2E3A4E',
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallOutlineText: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '600',
  },
  dangerSmallBtn: {
    backgroundColor: '#2A1618',
    borderWidth: 1,
    borderColor: '#5C2327',
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    paddingVertical: 14,
    alignItems: 'center',
  },
  emptyText: {
    color: '#94A3B8',
    fontSize: 12,
    textAlign: 'center',
  },
  errorText: {
    color: '#FCA5A5',
    fontSize: 11.5,
    marginBottom: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.82)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: {
    backgroundColor: '#111827',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#1F2937',
    padding: 18,
  },
  modalTitle: {
    color: '#F1F5F9',
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 6,
  },
  modalSub: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 14,
  },
  inputLabel: {
    color: '#94A3B8',
    fontSize: 9.5,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginBottom: 6,
    marginTop: 8,
  },
  modalInput: {
    backgroundColor: '#0B1120',
    borderWidth: 1,
    borderColor: '#1F2937',
    borderRadius: 9,
    color: '#F1F5F9',
    paddingHorizontal: 11,
    paddingVertical: 10,
    fontSize: 12.5,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  switchLabel: {
    color: '#E2E8F0',
    fontSize: 12.5,
    fontWeight: '600',
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  modalCancelBtn: {
    flex: 1,
    backgroundColor: '#1F2937',
    borderRadius: 9,
    paddingVertical: 11,
    alignItems: 'center',
  },
  modalCancelText: {
    color: '#CBD5E1',
    fontSize: 12.5,
    fontWeight: '700',
  },
  modalPrimaryBtn: {
    flex: 1,
    backgroundColor: '#1D4ED8',
    borderRadius: 9,
    paddingVertical: 11,
    alignItems: 'center',
  },
  modalPrimaryText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  tagItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1F2937',
  },
  tagName: {
    color: '#93C5FD',
    fontSize: 13,
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  scopesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 6,
  },
  scopeChip: {
    backgroundColor: '#0B1120',
    borderWidth: 1,
    borderColor: '#263042',
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  scopeChipActive: {
    backgroundColor: '#172554',
    borderColor: '#3B82F6',
  },
  scopeChipText: {
    color: '#94A3B8',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  scopeChipTextActive: {
    color: '#DBEAFE',
    fontWeight: '700',
  },
  secretDisplay: {
    backgroundColor: '#0B1120',
    borderWidth: 1,
    borderColor: '#2563EB',
    borderRadius: 9,
    padding: 12,
    marginBottom: 14,
  },
  secretText: {
    color: '#86EFAC',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
});
