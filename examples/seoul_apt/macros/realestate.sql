{# 매매와 전월세가 같은 모양의 문자열로 온다. 해석과 지표 식을 여기 한 벌만 둔다. #}

{% macro blank_to_null(col) %}
  {#- 원천은 빈 값을 NULL 이 아니라 공백 한 칸으로 보낸다. 그대로 두면 not_null 테스트를 통과해 버린다. -#}
  nullif(trim({{ col }}), '')
{% endmacro %}

{% macro manwon(col) %}
  {#- 금액은 «118,000» 처럼 쉼표가 박힌 만원 단위 문자열이다. -#}
  cast(nullif(replace(trim({{ col }}), ',', ''), '') as bigint)
{% endmacro %}

{% macro yy_dot_date(col) %}
  {#- 해제일·등기일은 YY.MM.DD 다(«26.06.08»). 모양이 다르면 NULL 로 둔다 — 원천이 형식을 바꿔도 빌드가 죽지 않게. -#}
  cast(try_to_timestamp(concat('20', trim({{ col }})), 'yyyy.MM.dd') as date)
{% endmacro %}

{% macro area_band(col) %}
  {#- 전용면적 구간(㎡). 국민주택규모(85)와 시장에서 쓰는 평형 경계를 따른다. -#}
  case when {{ col }} is null then null
       when {{ col }} <  60 then '~60'
       when {{ col }} <  85 then '60~85'
       when {{ col }} < 102 then '85~102'
       when {{ col }} < 135 then '102~135'
       else                      '135~'
  end
{% endmacro %}

{% macro area_band_sort(band) %}
  {#- 면적대를 크기 순으로 놓는 정렬 키. 글자 순서로는 '102~135' 가 '60~85' 보다 앞에 온다. -#}
  case {{ band }} when '~60' then 1 when '60~85' then 2 when '85~102' then 3 when '102~135' then 4 when '135~' then 5 end
{% endmacro %}

{% macro is_provisional(date_col) %}
  {{ date_col }} >= add_months(date_trunc('month', current_date()), {{ 1 - var('provisional_months') }})
{% endmacro %}

{% macro jeonse_ratio(jeonse, trade) %}
  {#- 전세가율(%) = 전세 보증금 중위 ÷ 매매가 중위 × 100. 단지와 구가 같은 식을 쓴다. -#}
  case when {{ trade }} > 0 then cast({{ jeonse }} * 100.0 / {{ trade }} as decimal(9, 2)) end
{% endmacro %}


{#
  단지명 정규화 — 매매와 전월세를 잇는 유일한 실마리다. 매매 자료에는 단지 번호가 없어 이름으로 잇는데,
  같은 단지가 「e편한세상」·「이편한세상」·「e-편한세상」 처럼 흔들려 들어온다.
  지나치게 세게 밀면 다른 단지가 합쳐진다. 끊긴 것은 미매칭으로 세어지지만 잘못 붙은 것은 보이지 않는다.
  순서: 괄호와 별칭 제거 → 소문자 → 표기 사전 → 이음 문자 제거. 이음 문자를 먼저 지우면 사전이 안 걸린다.
#}
{% macro normalize_apt_name(col) %}
  {%- set words = [
      ('e편한세상', '이편한세상'), ('e-편한세상', '이편한세상'), ('e 편한세상', '이편한세상'),
      ('the ', '더'), ('the-', '더'), ('자이', '자이'), ('xi', '자이'), ('raemian', '래미안'), ('prugio', '푸르지오'),
      ('ipark', '아이파크'), ('i-park', '아이파크'), ('hillstate', '힐스테이트'), ('sk view', 'sk뷰'), ('skview', 'sk뷰'),
      ('lotte castle', '롯데캐슬'), ('castle', '캐슬'), ('sharp', '샵'), ('주공아파트', '주공'), ('아파트', '')] -%}
  {%- set ns = namespace(e="lower(regexp_replace(trim(" ~ col ~ "), r'\([^)]*\)|（[^）]*）', ''))") -%}
  {%- for a, b in words -%}{%- set ns.e = "replace(" ~ ns.e ~ ", '" ~ a ~ "', '" ~ b ~ "')" -%}{%- endfor -%}
  nullif(regexp_replace({{ ns.e }}, r'[\s\-·.,_/＿]', ''), '')
{% endmacro %}
